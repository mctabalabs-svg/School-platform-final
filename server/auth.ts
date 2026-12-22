import { createHash, randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { NextFunction, Request, Response, Router } from 'express';
import rateLimit from 'express-rate-limit';
import { database, databaseUrl, isPreviewDemo, Queryable, withDatabaseSchema } from './database.js';
import { normalizePhone } from './notify.js';
import {
  AuthedRequest,
  HttpError,
  POSITIONS,
  ROLES,
  Role,
  SessionUser,
  audit,
  badRequest,
  forbidden,
  getSettings,
  handle,
  hasRole,
  validate,
} from './lib.js';

// SUPABASE_JWT_SECRET is injected by the Vercel ↔ Supabase integration.
const configuredSecret = process.env.JWT_SECRET || process.env.SUPABASE_JWT_SECRET;

/**
 * True only in the database-less demo preview when no real secret is configured. Serverless
 * instances must share a signing key, so one is derived from the deployment. It is not secret,
 * which is acceptable only because the preview holds public demo data; the platform console is
 * disabled in this mode.
 */
export const usingDerivedSecret = isPreviewDemo && (!configuredSecret || configuredSecret.length < 32);

const strongSecret = configuredSecret && configuredSecret.length >= 32 ? configuredSecret : null;

// With a hosted database but no JWT_SECRET (common on Vercel), derive the signing key from the
// database URL: it contains the database password, so it is secret and identical on every instance.
const secretFromDatabase =
  !strongSecret && databaseUrl ? createHash('sha256').update(`schoolhouse-jwt:${databaseUrl}`).digest('hex') : null;
if (secretFromDatabase) {
  console.warn('[Auth] JWT_SECRET is not set; deriving the signing key from the database URL. Set JWT_SECRET to rotate it independently.');
}

if (process.env.NODE_ENV === 'production' && !isPreviewDemo && !strongSecret && !secretFromDatabase) {
  throw new Error('JWT_SECRET must be configured with at least 32 characters in production.');
}
if (!configuredSecret && !isPreviewDemo && !secretFromDatabase) {
  console.warn('[Auth] JWT_SECRET is not set; using a random secret. Sessions end when the server restarts.');
}
export const JWT_SECRET = usingDerivedSecret
  ? createHash('sha256')
      .update(`schoolhouse-demo-preview:${process.env.VERCEL_PROJECT_PRODUCTION_URL || ''}:${process.env.VERCEL_GIT_REPO_ID || ''}`)
      .digest('hex')
  : strongSecret || secretFromDatabase || configuredSecret || randomBytes(32).toString('hex');
const TOKEN_TTL = process.env.SESSION_TTL || '8h';

const DUMMY_HASH = bcrypt.hashSync(randomBytes(16).toString('hex'), 10);

export function signToken(user: SessionUser) {
  return jwt.sign(
    {
      id: user.id,
      school_id: user.school_id,
      role: user.role,
      profile_id: user.profile_id,
      name: user.name,
      email: user.email,
    },
    JWT_SECRET,
    { expiresIn: TOKEN_TTL as any, algorithm: 'HS256' }
  );
}

/** Verifies the bearer token. No development fallbacks: every API call needs a real session. */
export function authenticate(req: Request, res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Please sign in to continue.' });
  }
  try {
    const decoded = jwt.verify(header.slice(7).trim(), JWT_SECRET, { algorithms: ['HS256'] }) as SessionUser;
    if (typeof decoded.id !== 'string' || typeof decoded.school_id !== 'string' || typeof decoded.role !== 'string') {
      return res.status(401).json({ error: 'Your session is invalid. Please sign in again.' });
    }
    (req as AuthedRequest).user = decoded;
    return next();
  } catch {
    return res.status(401).json({ error: 'Your session has expired. Please sign in again.' });
  }
}

export function requirePlatformAdmin(req: Request, res: Response, next: NextFunction) {
  const user = (req as AuthedRequest).user;
  if (usingDerivedSecret) {
    return res.status(503).json({ error: 'The platform console is disabled in the demo preview. Configure JWT_SECRET and a database.' });
  }
  if (user?.role !== 'platform_admin' || user.school_id !== '__platform__') {
    return res.status(403).json({ error: 'Only platform administrators can access this area.' });
  }
  return next();
}

/* ------------------------------------------------------------------ */
/* Account helpers                                                      */
/* ------------------------------------------------------------------ */

export function assertPassword(password: unknown, label = 'Password'): string {
  if (typeof password !== 'string' || password.length < 10) {
    throw badRequest(`${label} must be at least 10 characters.`);
  }
  if (Buffer.byteLength(password, 'utf8') > 72) throw badRequest(`${label} must be 72 bytes or fewer.`);
  if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) {
    throw badRequest(`${label} must include letters and numbers.`);
  }
  return password;
}

/** Directory key for a phone login, e.g. tel:+254712345678. */
export const phoneKey = (phone: string) => `tel:${phone}`;

/**
 * Creates a login in the current school schema and registers it in the global directory under
 * its email and/or phone. Without a password the account is created as "pending": the person
 * activates it by opening their invitation link and choosing a password.
 * Must run with search_path set to the school's schema.
 */
export async function createUserAccount(
  db: Queryable,
  input: {
    id: string;
    schoolId: string;
    email?: string | null;
    phone?: string | null;
    password?: string | null;
    firstName: string;
    lastName: string;
    role: Exclude<Role, 'platform_admin'>;
    mustChangePassword?: boolean;
    invitedBy?: string | null;
    jobTitle?: string | null;
  }
) {
  const email = input.email?.trim().toLowerCase() || null;
  const phone = normalizePhone(input.phone);
  if (!email && !phone) throw badRequest('An email address or phone number is needed to create a login.');

  if (email) {
    const existing = await db.query(
      `SELECT 1 FROM users WHERE LOWER(email) = $1
       UNION ALL SELECT 1 FROM public.platform_admins WHERE LOWER(email) = $1 LIMIT 1;`,
      [email]
    );
    if (existing.rows.length) throw new HttpError(409, `${email} already has an account at this school.`);
  }
  if (phone) {
    const existing = await db.query(`SELECT 1 FROM users WHERE phone = $1 LIMIT 1;`, [phone]);
    if (existing.rows.length) throw new HttpError(409, `The phone number ${phone} already has an account at this school.`);
  }

  const hash = await bcrypt.hash(input.password || randomBytes(24).toString('hex'), 12);
  await db.query(
    `INSERT INTO users (id, school_id, email, password_hash, first_name, last_name, role, status, phone,
                        must_change_password, invited_at, invited_by, job_title)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13);`,
    [
      input.id,
      input.schoolId,
      email,
      hash,
      input.firstName,
      input.lastName,
      input.role,
      input.password ? 'active' : 'pending',
      phone,
      Boolean(input.mustChangePassword),
      input.password ? null : new Date().toISOString(),
      input.invitedBy || null,
      input.jobTitle || null,
    ]
  );
  await syncDirectory(db, input.schoolId, input.id, email, phone);
}

/** Rewrites a user's directory entries (email and phone) after their contact details change. */
export async function syncDirectory(db: Queryable, schoolId: string, userId: string, email: string | null, phone: string | null) {
  await db.query(`DELETE FROM public.user_directory WHERE school_id = $1 AND user_id = $2;`, [schoolId, userId]);
  for (const key of [email?.toLowerCase(), phone ? phoneKey(phone) : null]) {
    if (!key) continue;
    await db.query(
      `INSERT INTO public.user_directory (email, school_id, user_id) VALUES ($1, $2, $3)
       ON CONFLICT (email, school_id) DO UPDATE SET user_id = EXCLUDED.user_id;`,
      [key, schoolId, userId]
    );
  }
}

export async function resolveProfileId(db: Queryable, userId: string, role: string): Promise<string | null> {
  const lookup: Record<string, string> = {
    teacher: 'SELECT id FROM teachers WHERE user_id = $1 LIMIT 1',
    accountant: 'SELECT id FROM teachers WHERE user_id = $1 LIMIT 1',
    librarian: 'SELECT id FROM teachers WHERE user_id = $1 LIMIT 1',
    nurse: 'SELECT id FROM teachers WHERE user_id = $1 LIMIT 1',
    staff: 'SELECT id FROM teachers WHERE user_id = $1 LIMIT 1',
    parent: 'SELECT id FROM guardians WHERE user_id = $1 LIMIT 1',
    student: 'SELECT id FROM students WHERE user_id = $1 LIMIT 1',
  };
  const sql = lookup[role];
  if (!sql) return userId;
  const { rows } = await db.query<{ id: string }>(sql, [userId]);
  return rows[0]?.id ?? null;
}

/* ------------------------------------------------------------------ */
/* Ownership checks                                                     */
/* ------------------------------------------------------------------ */

/**
 * Whether the signed-in user may see a student's records.
 * Staff: yes. Parents: only linked children. Students: only themselves.
 */
export async function canAccessStudent(user: SessionUser, studentId: string): Promise<boolean> {
  if (hasRole(user, ROLES.staff)) return true;
  if (user.role === 'student') return user.profile_id === studentId;
  if (user.role === 'parent') {
    const { rows } = await database.query(
      `SELECT 1 FROM student_guardians sg JOIN guardians g ON g.id = sg.guardian_id
       WHERE g.user_id = $1 AND sg.student_id = $2 LIMIT 1;`,
      [user.id, studentId]
    );
    return rows.length > 0;
  }
  return false;
}

export async function assertStudentAccess(user: SessionUser, studentId: string) {
  if (!(await canAccessStudent(user, studentId))) {
    throw forbidden('You can only view records for your own children or yourself.');
  }
}

/** Students a parent or student account is allowed to see. */
export async function linkedStudentIds(user: SessionUser): Promise<string[]> {
  if (user.role === 'student') return user.profile_id ? [user.profile_id] : [];
  if (user.role !== 'parent') return [];
  const { rows } = await database.query<{ student_id: string }>(
    `SELECT sg.student_id FROM student_guardians sg JOIN guardians g ON g.id = sg.guardian_id WHERE g.user_id = $1;`,
    [user.id]
  );
  return rows.map((r) => r.student_id);
}

/* ------------------------------------------------------------------ */
/* Routes                                                               */
/* ------------------------------------------------------------------ */

export const loginRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: Number(process.env.LOGIN_RATE_LIMIT || 10),
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Too many sign-in attempts. Please wait 15 minutes and try again.' },
});

type Candidate = {
  user: any;
  school: { id: string; name: string; schema_name: string; status: string; slug: string | null };
};

/** Public auth routes (no token required). */
export const publicAuthRouter = Router();

publicAuthRouter.post(
  '/login',
  loginRateLimit,
  handle(async (req, res) => {
    // Sign in with an email address or a phone number (common for parents).
    const identifier = typeof (req.body?.identifier ?? req.body?.email) === 'string' ? String(req.body.identifier ?? req.body.email).trim() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const chosenSchool = typeof req.body?.school_id === 'string' ? req.body.school_id : undefined;
    if (!identifier || !password || identifier.length > 255 || Buffer.byteLength(password, 'utf8') > 72) {
      throw badRequest('Enter your email or phone number and your password.');
    }
    const isEmail = identifier.includes('@');
    const phone = isEmail ? null : normalizePhone(identifier);
    if (!isEmail && !phone) throw badRequest('Enter a valid email address or phone number.');
    const email = isEmail ? identifier.toLowerCase() : '';
    const directoryKey = isEmail ? email : phoneKey(phone!);

    // 1. Platform administrators (email only).
    const platform = isEmail
      ? await database.query<any>(`SELECT * FROM public.platform_admins WHERE LOWER(email) = $1 LIMIT 1;`, [email])
      : { rows: [] as any[] };
    if (platform.rows[0]) {
      const admin = platform.rows[0];
      if (!(await bcrypt.compare(password, admin.password_hash))) {
        return res.status(401).json({ error: 'The email or password is incorrect.' });
      }
      const user: SessionUser = {
        id: admin.id,
        school_id: '__platform__',
        role: 'platform_admin',
        profile_id: admin.id,
        name: `${admin.first_name} ${admin.last_name}`,
        email: admin.email,
      };
      return { token: signToken(user), user };
    }

    // 2. School users via the global directory.
    const directory = await database.query<any>(
      `SELECT d.user_id, s.id, s.name, s.schema_name, s.status, s.slug
       FROM public.user_directory d JOIN public.schools s ON s.id = d.school_id
       WHERE d.email = $1 ORDER BY s.name;`,
      [directoryKey]
    );

    const valid: Candidate[] = [];
    let pendingInvite = false;
    for (const school of directory.rows) {
      if (chosenSchool && school.id !== chosenSchool) continue;
      const found = await withDatabaseSchema(school.schema_name, () =>
        database.query<any>(
          isEmail ? `SELECT * FROM users WHERE id = $1 AND LOWER(email) = $2 LIMIT 1;` : `SELECT * FROM users WHERE id = $1 AND phone = $2 LIMIT 1;`,
          [school.user_id, isEmail ? email : phone]
        )
      );
      const user = found.rows[0];
      if (user?.status === 'pending') pendingInvite = true;
      else if (user && (await bcrypt.compare(password, user.password_hash))) valid.push({ user, school });
    }

    if (!valid.length) {
      if (pendingInvite) {
        return res.status(403).json({
          error: 'You’ve been invited but haven’t set up your account yet. Open the invitation link sent to you, or ask your school to resend it.',
        });
      }
      if (!directory.rows.length) await bcrypt.compare(password, DUMMY_HASH);
      return res.status(401).json({ error: `The ${isEmail ? 'email' : 'phone number'} or password is incorrect.` });
    }

    if (valid.length > 1) {
      return res.status(200).json({
        choose_school: valid.map((c) => ({ id: c.school.id, name: c.school.name })),
      });
    }

    const { user, school } = valid[0];
    if (school.status === 'suspended') {
      return res.status(403).json({ error: 'This school workspace is suspended. Please contact support.' });
    }
    if (user.status !== 'active') {
      return res.status(403).json({ error: 'Your account is not active. Please contact your school office.' });
    }

    const session = await withDatabaseSchema(school.schema_name, async () => {
      const profileId = await resolveProfileId(database, user.id, user.role);
      await database.query(`UPDATE users SET last_login_at = CURRENT_TIMESTAMP WHERE id = $1;`, [user.id]);
      const sessionUser: SessionUser = {
        id: user.id,
        school_id: school.id,
        role: user.role,
        profile_id: profileId,
        name: `${user.first_name} ${user.last_name}`,
        email: user.email || user.phone,
        school_name: school.name,
      };
      await audit(sessionUser, 'LOGIN', 'auth', user.id, { ip: req.ip, via: isEmail ? 'email' : 'phone' });
      return sessionUser;
    });

    return {
      token: signToken(session),
      user: { ...session, must_change_password: Boolean(user.must_change_password) },
    };
  })
);

/** Authenticated auth routes. */
export const authRouter = Router();

authRouter.get(
  '/profile',
  handle(async (req) => {
    const user = req.user;
    if (user.role === 'platform_admin') {
      const { rows } = await database.query<any>(
        `SELECT id, email, first_name, last_name FROM public.platform_admins WHERE id = $1;`,
        [user.id]
      );
      if (!rows[0]) throw new HttpError(401, 'Your account no longer exists.');
      return { user: { ...user, name: `${rows[0].first_name} ${rows[0].last_name}` } };
    }

    const { rows } = await database.query<any>(
      `SELECT id, email, first_name, last_name, role, status, phone, must_change_password, last_login_at
       FROM users WHERE id = $1;`,
      [user.id]
    );
    const row = rows[0];
    if (!row || row.status !== 'active') throw new HttpError(401, 'Your account is no longer active.');

    const schoolRes = await database.query<any>(
      `SELECT id, name, slug, plan, trial_ends_at, onboarding_completed, logo_url, status, verification_status, verification_notes
       FROM public.schools WHERE id = $1;`,
      [user.school_id]
    );
    const settings = await getSettings();
    const profileId = await resolveProfileId(database, row.id, row.role);

    return {
      user: {
        id: row.id,
        school_id: user.school_id,
        role: row.role,
        profile_id: profileId,
        name: `${row.first_name} ${row.last_name}`,
        first_name: row.first_name,
        last_name: row.last_name,
        email: row.email,
        phone: row.phone,
        must_change_password: row.must_change_password,
        school_name: schoolRes.rows[0]?.name,
        staff_id: user.staff_id || null,
        capabilities: user.capabilities || [],
        positions: (user.positions || []).map((p) => ({ id: p, label: POSITIONS[p]?.label || p })),
        departments_led: user.departments_led || [],
      },
      school: schoolRes.rows[0],
      settings: {
        currency: settings.currency,
        motto: settings.motto,
        logo_url: settings.logo_url || schoolRes.rows[0]?.logo_url || null,
        primary_color: settings.primary_color,
        curriculum: settings.curriculum,
      },
    };
  })
);

authRouter.post(
  '/change-password',
  handle(async (req) => {
    if (req.user.role === 'platform_admin') throw badRequest('Platform passwords are managed through the environment.');
    const current = typeof req.body?.current_password === 'string' ? req.body.current_password : '';
    const next = assertPassword(req.body?.new_password, 'New password');
    const { rows } = await database.query<any>('SELECT password_hash FROM users WHERE id = $1;', [req.user.id]);
    if (!rows[0] || !(await bcrypt.compare(current, rows[0].password_hash))) {
      throw badRequest('Your current password is incorrect.');
    }
    const hash = await bcrypt.hash(next, 12);
    await database.query(
      `UPDATE users SET password_hash = $1, must_change_password = FALSE, updated_at = CURRENT_TIMESTAMP WHERE id = $2;`,
      [hash, req.user.id]
    );
    await audit(req.user, 'PASSWORD_CHANGED', 'auth', req.user.id);
    return { success: true };
  })
);

authRouter.patch(
  '/me',
  handle(async (req) => {
    if (req.user.role === 'platform_admin') throw badRequest('Not available for platform accounts.');
    const values = validate(
      req.body,
      { first_name: { type: 'string', max: 128 }, last_name: { type: 'string', max: 128 }, phone: { type: 'phone' } },
      true
    );
    if (values.first_name === null || values.last_name === null) throw badRequest('Your name cannot be empty.');
    if (values.phone !== undefined) {
      const current = (await database.query<any>('SELECT email FROM users WHERE id = $1;', [req.user.id])).rows[0];
      values.phone = values.phone ? normalizePhone(values.phone) : null;
      if (!values.phone && !current?.email) throw badRequest('Keep a phone number — it’s how you sign in.');
      if (values.phone) {
        const taken = await database.query('SELECT 1 FROM users WHERE phone = $1 AND id <> $2;', [values.phone, req.user.id]);
        if (taken.rows.length) throw new HttpError(409, 'That phone number is already used by another account.');
      }
      await syncDirectory(database, req.user.school_id, req.user.id, current?.email || null, values.phone);
    }
    const keys = Object.keys(values);
    if (!keys.length) return { success: true };
    await database.query(
      `UPDATE users SET ${keys.map((k, i) => `${k} = $${i + 1}`).join(', ')}, updated_at = CURRENT_TIMESTAMP
       WHERE id = $${keys.length + 1};`,
      [...keys.map((k) => values[k]), req.user.id]
    );
    return { success: true };
  })
);
