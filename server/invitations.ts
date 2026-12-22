import { createHash, randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { Request, Router } from 'express';
import rateLimit from 'express-rate-limit';
import { database, Queryable, withDatabaseSchema } from './database.js';
import { assertPassword, phoneKey, resolveProfileId, signToken } from './auth.js';
import { Delivery, emailConfigured, emailHtml, normalizePhone, notify, smsConfigured } from './notify.js';
import { HttpError, SessionUser, audit, badRequest, getSettings, handle, notFound } from './lib.js';

/* ------------------------------------------------------------------ */
/* Tokens & links                                                       */
/* ------------------------------------------------------------------ */

const INVITE_DAYS = 7;
const RESET_HOURS = 24;
const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

export const ROLE_NAMES: Record<string, string> = {
  admin: 'School administrator',
  super_admin: 'Super administrator',
  principal: 'Principal',
  deputy_principal: 'Deputy principal',
  teacher: 'Teacher',
  accountant: 'Bursar',
  librarian: 'Librarian',
  nurse: 'School nurse',
  staff: 'Staff member',
  board: 'Board of Management member',
  parent: 'Parent',
  student: 'Student',
};

/** Public base URL used in links that leave the app (emails, SMS, WhatsApp). */
export function publicBaseUrl(req: Request) {
  if (process.env.APP_URL) return process.env.APP_URL.replace(/\/$/, '');
  const proto = (req.headers['x-forwarded-proto'] as string)?.split(',')[0] || req.protocol;
  const host = (req.headers['x-forwarded-host'] as string) || req.get('host');
  return `${proto}://${host}`;
}

/** Issues a one-time link and invalidates earlier unused links of the same purpose. */
async function issueToken(db: Queryable, schoolId: string, userId: string, purpose: 'invite' | 'reset', actor: string) {
  const token = randomBytes(32).toString('base64url');
  const expires = new Date(Date.now() + (purpose === 'invite' ? INVITE_DAYS * 86_400_000 : RESET_HOURS * 3_600_000));
  await db.query(
    `UPDATE public.invitations SET used_at = CURRENT_TIMESTAMP
     WHERE school_id = $1 AND user_id = $2 AND purpose = $3 AND used_at IS NULL;`,
    [schoolId, userId, purpose]
  );
  await db.query(
    `INSERT INTO public.invitations (token_hash, school_id, user_id, purpose, expires_at, created_by)
     VALUES ($1, $2, $3, $4, $5, $6);`,
    [hashToken(token), schoolId, userId, purpose, expires.toISOString(), actor]
  );
  return { token, expires_at: expires.toISOString() };
}

export interface InviteResult {
  user_id: string;
  name: string;
  email: string | null;
  phone: string | null;
  role: string;
  link: string;
  expires_at: string;
  delivery: Delivery;
  share_text: string;
}

/**
 * Creates (or re-creates) an invitation link for a pending user and sends it by email/SMS.
 * Must run with search_path set to the school's schema.
 */
export async function sendInvitation(
  req: Request,
  actor: SessionUser,
  userId: string,
  options: { childNames?: string[] } = {}
): Promise<InviteResult> {
  const { rows } = await database.query<any>('SELECT id, first_name, last_name, email, phone, role, status FROM users WHERE id = $1;', [userId]);
  const user = rows[0];
  if (!user) throw notFound('User');
  if (user.status === 'active') throw new HttpError(409, `${user.first_name} has already set up their account.`);

  const settings = await getSettings();
  const school = settings.school_name || actor.school_name || 'your school';
  const { token, expires_at } = await issueToken(database, actor.school_id, user.id, 'invite', actor.name);
  const link = `${publicBaseUrl(req)}/invite/${token}`;
  const roleName = ROLE_NAMES[user.role] || 'member';
  const children = options.childNames?.filter(Boolean) || [];

  let subject: string;
  let lines: string[];
  let sms: string;
  if (user.role === 'parent') {
    const who = children.length ? `${children.join(' and ')} ${children.length > 1 ? 'are' : 'is'} now registered at ${school}.` : `You’ve been added as a parent at ${school}.`;
    subject = `Your parent portal for ${school}`;
    lines = [
      `Hi ${user.first_name},`,
      who,
      'Set up your parent portal account to see fee balances and pay by M-Pesa, report cards, attendance, homework and school announcements.',
      `This link is personal and expires in ${INVITE_DAYS} days.`,
    ];
    sms = `${school}: ${children.length ? `${children.join(' & ')} ${children.length > 1 ? 'are' : 'is'} registered. ` : ''}Set up your parent portal: ${link}`;
  } else {
    subject = `You’re invited to join ${school}`;
    lines = [
      `Hi ${user.first_name},`,
      `${actor.name} has invited you to join ${school} as ${roleName}.`,
      'Open the link below to choose your password. You’ll see the classes, records and tools that match your role.',
      `This link is personal and expires in ${INVITE_DAYS} days.`,
    ];
    sms = `${school}: ${actor.name} invited you to join as ${roleName}. Set up your account: ${link}`;
  }

  const delivery = await notify({
    name: `${user.first_name} ${user.last_name}`,
    email: user.email,
    phone: user.phone,
    subject,
    text: `${lines.join('\n\n')}\n\n${link}`,
    html: emailHtml({ heading: subject, paragraphs: lines, buttonLabel: user.role === 'parent' ? 'Open the parent portal' : 'Accept invitation', buttonUrl: link, footer: `Sent by ${school}. If you weren’t expecting this, you can ignore it.` }),
    sms,
    actor: actor.name,
  });
  await database.query(`UPDATE users SET invited_at = CURRENT_TIMESTAMP, invited_by = $1 WHERE id = $2;`, [actor.name, user.id]);
  await audit(actor, 'INVITATION_SENT', 'users', user.id, { role: user.role, email: delivery.email, sms: delivery.sms });

  return {
    user_id: user.id,
    name: `${user.first_name} ${user.last_name}`,
    email: user.email,
    phone: user.phone,
    role: user.role,
    link,
    expires_at,
    delivery,
    share_text: sms,
  };
}

/** Issues a password-reset link for an active user and sends it. */
export async function sendPasswordReset(req: Request, actorName: string, schoolId: string, userId: string) {
  const { rows } = await database.query<any>('SELECT id, first_name, last_name, email, phone, status FROM users WHERE id = $1;', [userId]);
  const user = rows[0];
  if (!user) throw notFound('User');
  const settings = await getSettings();
  const school = settings.school_name || 'your school';
  const { token, expires_at } = await issueToken(database, schoolId, user.id, user.status === 'pending' ? 'invite' : 'reset', actorName);
  const link = `${publicBaseUrl(req)}/${user.status === 'pending' ? 'invite' : 'reset'}/${token}`;
  const lines = [`Hi ${user.first_name},`, `Use the link below to choose a new password for ${school}.`, `It expires in ${RESET_HOURS} hours. If you didn’t ask for this, you can ignore it.`];
  const delivery = await notify({
    name: `${user.first_name} ${user.last_name}`,
    email: user.email,
    phone: user.phone,
    subject: `Reset your ${school} password`,
    text: `${lines.join('\n\n')}\n\n${link}`,
    html: emailHtml({ heading: 'Reset your password', paragraphs: lines, buttonLabel: 'Choose a new password', buttonUrl: link, footer: `Sent by ${school}.` }),
    sms: `${school}: reset your password here: ${link}`,
    actor: actorName,
  });
  return { link, expires_at, delivery, name: `${user.first_name} ${user.last_name}`, email: user.email, phone: user.phone, share_text: `${school}: reset your password here: ${link}` };
}

/* ------------------------------------------------------------------ */
/* Public routes                                                        */
/* ------------------------------------------------------------------ */

const tokenLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Too many attempts. Please wait a few minutes and try again.' },
});

async function resolveToken(token: string) {
  if (!/^[A-Za-z0-9_-]{20,100}$/.test(token)) throw notFound('Link');
  const { rows } = await database.query<any>(
    `SELECT i.*, s.name AS school_name, s.schema_name, s.status AS school_status, s.logo_url
     FROM public.invitations i JOIN public.schools s ON s.id = i.school_id
     WHERE i.token_hash = $1;`,
    [hashToken(token)]
  );
  const invite = rows[0];
  if (!invite) throw new HttpError(404, 'This link is not valid. Ask your school to send a new one.');
  if (invite.used_at) throw new HttpError(410, 'This link has already been used. Sign in, or ask your school for a new link.');
  if (new Date(invite.expires_at).getTime() < Date.now()) throw new HttpError(410, 'This link has expired. Ask your school to send a new one.');
  if (invite.school_status === 'suspended') throw new HttpError(403, 'This school workspace is suspended.');
  return invite;
}

export const invitationPublicRouter = Router();

invitationPublicRouter.get(
  '/invitations/:token',
  tokenLimit,
  handle(async (req) => {
    const invite = await resolveToken(String(req.params.token));
    const details = await withDatabaseSchema(invite.schema_name, async () => {
      const { rows } = await database.query<any>('SELECT first_name, last_name, email, phone, role, status FROM users WHERE id = $1;', [invite.user_id]);
      const user = rows[0];
      if (!user) throw notFound('Account');
      let children: string[] = [];
      if (user.role === 'parent') {
        const kids = await database.query<any>(
          `SELECT s.first_name FROM guardians g JOIN student_guardians sg ON sg.guardian_id = g.id JOIN students s ON s.id = sg.student_id
           WHERE g.user_id = $1 ORDER BY s.first_name;`,
          [invite.user_id]
        );
        children = kids.rows.map((k) => k.first_name);
      }
      const settings = await getSettings();
      return { user, children, motto: settings.motto, logo: settings.logo_url };
    });
    return {
      purpose: invite.purpose,
      school: { name: invite.school_name, motto: details.motto, logo_url: details.logo || invite.logo_url },
      person: {
        first_name: details.user.first_name,
        last_name: details.user.last_name,
        email: details.user.email,
        phone: details.user.phone,
        role: details.user.role,
        role_name: ROLE_NAMES[details.user.role],
      },
      children: details.children,
      invited_by: invite.created_by,
      expires_at: invite.expires_at,
    };
  })
);

/** Accepts an invitation (or completes a reset): sets the password and signs the person in. */
invitationPublicRouter.post(
  '/invitations/:token/accept',
  tokenLimit,
  handle(async (req) => {
    const invite = await resolveToken(String(req.params.token));
    const password = assertPassword(req.body?.password);
    const firstName = typeof req.body?.first_name === 'string' ? req.body.first_name.trim().slice(0, 128) : '';
    const lastName = typeof req.body?.last_name === 'string' ? req.body.last_name.trim().slice(0, 128) : '';
    const phoneInput = typeof req.body?.phone === 'string' && req.body.phone.trim() ? req.body.phone : null;
    const phone = phoneInput ? normalizePhone(phoneInput) : null;
    if (phoneInput && !phone) throw badRequest('Enter a valid phone number.');

    const session = await withDatabaseSchema(invite.schema_name, () =>
      database.transaction(async (tx) => {
        const { rows } = await tx.query<any>('SELECT * FROM users WHERE id = $1 FOR UPDATE;', [invite.user_id]);
        const user = rows[0];
        if (!user) throw notFound('Account');
        if (user.status === 'suspended') throw new HttpError(403, 'This account has been suspended. Contact your school.');

        const hash = await bcrypt.hash(password, 12);
        const nextPhone = invite.purpose === 'invite' && phone ? phone : user.phone;
        if (nextPhone && nextPhone !== user.phone) {
          const taken = await tx.query('SELECT 1 FROM users WHERE phone = $1 AND id <> $2;', [nextPhone, user.id]);
          if (taken.rows.length) throw new HttpError(409, 'That phone number is already used by another account at this school.');
        }
        await tx.query(
          `UPDATE users SET password_hash = $1, status = 'active', must_change_password = FALSE,
             first_name = COALESCE(NULLIF($2, ''), first_name), last_name = COALESCE(NULLIF($3, ''), last_name),
             phone = $4, last_login_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
           WHERE id = $5;`,
          [hash, invite.purpose === 'invite' ? firstName : '', invite.purpose === 'invite' ? lastName : '', nextPhone, user.id]
        );
        // Keep linked staff / guardian profiles in step with the person's details.
        if (nextPhone) {
          await tx.query('UPDATE teachers SET phone = COALESCE(phone, $1) WHERE user_id = $2;', [nextPhone, user.id]);
        }
        await tx.query(
          `DELETE FROM public.user_directory WHERE school_id = $1 AND user_id = $2;`,
          [invite.school_id, user.id]
        );
        for (const key of [user.email?.toLowerCase(), nextPhone ? phoneKey(nextPhone) : null]) {
          if (key) {
            await tx.query(
              `INSERT INTO public.user_directory (email, school_id, user_id) VALUES ($1, $2, $3)
               ON CONFLICT (email, school_id) DO UPDATE SET user_id = EXCLUDED.user_id;`,
              [key, invite.school_id, user.id]
            );
          }
        }
        await tx.query(`UPDATE public.invitations SET used_at = CURRENT_TIMESTAMP WHERE token_hash = $1;`, [invite.token_hash]);

        const refreshed = (await tx.query<any>('SELECT * FROM users WHERE id = $1;', [user.id])).rows[0];
        const profileId = await resolveProfileId(tx, user.id, refreshed.role);
        const sessionUser: SessionUser = {
          id: refreshed.id,
          school_id: invite.school_id,
          role: refreshed.role,
          profile_id: profileId,
          name: `${refreshed.first_name} ${refreshed.last_name}`,
          email: refreshed.email || refreshed.phone,
          school_name: invite.school_name,
        };
        await audit(sessionUser, invite.purpose === 'invite' ? 'INVITATION_ACCEPTED' : 'PASSWORD_RESET_COMPLETED', 'auth', user.id, {}, tx);
        return sessionUser;
      })
    );
    return { token: signToken(session), user: session };
  })
);

/**
 * Self-service "forgot password". Always answers the same way so it cannot be used to find out
 * whether an account exists. Links go out by email or SMS when those channels are configured.
 */
invitationPublicRouter.post(
  '/forgot-password',
  rateLimit({ windowMs: 60 * 60 * 1000, limit: 10, standardHeaders: 'draft-8', legacyHeaders: false, message: { error: 'Too many requests. Please try again later.' } }),
  handle(async (req) => {
    const identifier = typeof req.body?.identifier === 'string' ? req.body.identifier.trim() : '';
    if (!identifier) throw badRequest('Enter the email or phone number you sign in with.');
    const isEmail = identifier.includes('@');
    const phone = isEmail ? null : normalizePhone(identifier);
    const key = isEmail ? identifier.toLowerCase() : phone ? phoneKey(phone) : null;
    const canDeliver = isEmail ? emailConfigured() : smsConfigured();

    if (key && canDeliver) {
      const { rows } = await database.query<any>(
        `SELECT d.user_id, s.id AS school_id, s.schema_name FROM public.user_directory d
         JOIN public.schools s ON s.id = d.school_id WHERE d.email = $1 AND s.status = 'active';`,
        [key]
      );
      for (const row of rows) {
        await withDatabaseSchema(row.schema_name, () => sendPasswordReset(req, 'Self-service reset', row.school_id, row.user_id)).catch((e) =>
          console.error('[Auth] Reset email failed', e)
        );
      }
    }
    return {
      success: true,
      delivery_available: canDeliver,
      message: canDeliver
        ? `If an account matches, we’ve sent a reset link to that ${isEmail ? 'email address' : 'phone number'}. It expires in ${RESET_HOURS} hours.`
        : 'Password reset by message isn’t switched on for this installation yet. Please ask your school office — they can send you a reset link instantly.',
    };
  })
);
