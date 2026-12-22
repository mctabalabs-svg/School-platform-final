import { randomUUID } from 'node:crypto';
import { NextFunction, Request, Response, RequestHandler } from 'express';
import { database, Queryable } from './database.js';
import { DEFAULT_SETTINGS } from './schema.js';

/* ------------------------------------------------------------------ */
/* Types                                                                */
/* ------------------------------------------------------------------ */

export interface SessionUser {
  id: string;
  school_id: string;
  role: Role;
  profile_id: string | null;
  name: string;
  email: string;
  school_name?: string;
  /** Loaded per request from the person's responsibilities (never trusted from the token). */
  capabilities?: Capability[];
  positions?: string[];
  /** Names of departments this person heads. */
  departments_led?: string[];
  staff_id?: string | null;
}

/* ------------------------------------------------------------------ */
/* Responsibilities → capabilities                                      */
/* ------------------------------------------------------------------ */

/**
 * What a responsibility lets someone do beyond their basic role.
 * - academics: timetable, classes, subjects, assessments and report cards for every class
 * - discipline: the discipline register for the whole school
 * - welfare: clinic visits and learners' health notes
 * - boarding: dormitories and boarders' allocations
 * - admissions: applications and enrolment
 * - events: the school calendar
 * - communications: announcements
 */
export type Capability = 'academics' | 'discipline' | 'welfare' | 'boarding' | 'admissions' | 'events' | 'communications';

export const POSITIONS: Record<string, { label: string; group: 'leadership' | 'academic' | 'pastoral' | 'operations'; single: boolean; capabilities: Capability[]; description: string }> = {
  principal: { label: 'Principal / Head teacher', group: 'leadership', single: true, capabilities: ['academics', 'discipline', 'welfare', 'boarding', 'admissions', 'events', 'communications'], description: 'Leads the school.' },
  deputy_academics: { label: 'Deputy Principal – Academics', group: 'leadership', single: true, capabilities: ['academics', 'admissions', 'events', 'communications'], description: 'Curriculum, timetable, exams and results.' },
  deputy_administration: { label: 'Deputy Principal – Administration & Discipline', group: 'leadership', single: true, capabilities: ['discipline', 'welfare', 'boarding', 'events', 'communications'], description: 'Discipline, welfare, boarding and daily administration.' },
  director_of_studies: { label: 'Director of Studies', group: 'academic', single: true, capabilities: ['academics'], description: 'Timetable, assessments and report cards across all classes.' },
  exams_officer: { label: 'Examinations officer', group: 'academic', single: true, capabilities: ['academics'], description: 'Internal and national examinations.' },
  senior_teacher: { label: 'Senior teacher', group: 'academic', single: false, capabilities: ['discipline'], description: 'Supports leadership with discipline and staff.' },
  discipline_master: { label: 'Discipline master / mistress', group: 'pastoral', single: false, capabilities: ['discipline'], description: 'Keeps the discipline register.' },
  guidance_counselling: { label: 'Guidance & counselling', group: 'pastoral', single: false, capabilities: ['welfare', 'discipline'], description: 'Learner wellbeing and counselling.' },
  boarding_master: { label: 'Boarding master / matron', group: 'pastoral', single: false, capabilities: ['boarding', 'welfare'], description: 'Dormitories and boarders’ welfare.' },
  games_master: { label: 'Games & sports master', group: 'operations', single: false, capabilities: ['events'], description: 'Sports, games and co-curricular events.' },
  secretary: { label: 'School secretary / registrar', group: 'operations', single: false, capabilities: ['admissions', 'communications'], description: 'Admissions, enquiries and notices.' },
};

export const hasCap = (user: SessionUser, cap: Capability) => Boolean(user.capabilities?.includes(cap));

/** Route guard: role in one of the groups, OR holding one of the capabilities. */
export function allowOr(group: Role[], caps: Capability[]): RequestHandler {
  const permitted = new Set(group);
  return (req, res, next) => {
    const user = (req as AuthedRequest).user;
    if (!user) return res.status(401).json({ error: 'Please sign in.' });
    if (permitted.has(user.role) || caps.some((c) => user.capabilities?.includes(c))) return next();
    return res.status(403).json({ error: 'Your role does not have access to this area.' });
  };
}

export type Role =
  | 'platform_admin'
  | 'admin'
  | 'super_admin'
  | 'principal'
  | 'deputy_principal'
  | 'teacher'
  | 'accountant'
  | 'librarian'
  | 'nurse'
  | 'staff'
  | 'board'
  | 'parent'
  | 'student';

export type AuthedRequest = Request & { user: SessionUser };

/* Role groups used by route guards. Board members appear in read groups; every write by a
   board member is refused centrally (see boardReadOnly), so their access is view-only. */
export const ROLES = {
  leadership: ['admin', 'super_admin', 'principal', 'deputy_principal', 'board'] as Role[],
  staff: ['admin', 'super_admin', 'principal', 'deputy_principal', 'teacher', 'accountant', 'librarian', 'nurse', 'staff', 'board'] as Role[],
  academic: ['admin', 'super_admin', 'principal', 'deputy_principal', 'teacher', 'board'] as Role[],
  finance: ['admin', 'super_admin', 'principal', 'accountant', 'board'] as Role[],
  library: ['admin', 'super_admin', 'principal', 'deputy_principal', 'librarian'] as Role[],
  welfare: ['admin', 'super_admin', 'principal', 'deputy_principal', 'teacher', 'nurse'] as Role[],
  everyone: ['admin', 'super_admin', 'principal', 'deputy_principal', 'teacher', 'accountant', 'librarian', 'nurse', 'staff', 'board', 'parent', 'student'] as Role[],
};

/* ------------------------------------------------------------------ */
/* Errors & handlers                                                    */
/* ------------------------------------------------------------------ */

export class HttpError extends Error {
  constructor(public status: number, message: string, public details?: unknown) {
    super(message);
  }
}

export const badRequest = (message: string, details?: unknown) => new HttpError(400, message, details);
export const notFound = (what = 'Record') => new HttpError(404, `${what} not found.`);
export const forbidden = (message = 'You do not have permission to do that.') => new HttpError(403, message);
export const conflict = (message: string) => new HttpError(409, message);

type Handler = (req: AuthedRequest, res: Response) => Promise<unknown> | unknown;

/** Wraps an async route so thrown errors reach the error middleware. */
export function handle(fn: Handler): RequestHandler {
  return (req, res, next) => {
    Promise.resolve(fn(req as AuthedRequest, res))
      .then((result) => {
        if (result !== undefined && !res.headersSent) res.json(result);
      })
      .catch(next);
  };
}

export function errorMiddleware(error: any, _req: Request, res: Response, _next: NextFunction) {
  if (res.headersSent) return;
  if (error instanceof HttpError) {
    return res.status(error.status).json({ error: error.message, details: error.details });
  }
  if (error?.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'The request body is not valid JSON.' });
  }
  if (error?.type === 'entity.too.large') {
    return res.status(413).json({ error: 'The request body is too large.' });
  }
  // PostgreSQL constraint errors → friendly messages.
  if (error?.code === '23505') return res.status(409).json({ error: 'A record with those details already exists.' });
  if (error?.code === '23503') return res.status(409).json({ error: 'This record is linked to other records.' });
  if (error?.code === '23514') return res.status(400).json({ error: 'One of the values is not allowed.' });
  if (error?.code === '22P02' || error?.code === '22007' || error?.code === '22008') {
    return res.status(400).json({ error: 'One of the values has an invalid format.' });
  }
  console.error('[API] Unhandled error:', error);
  return res.status(500).json({ error: 'Something went wrong on our side. Please try again.' });
}

/** Route guard: the signed-in user must hold one of the given roles. */
export function allow(...groups: Role[][]): RequestHandler {
  const permitted = new Set(groups.flat());
  return (req, res, next) => {
    const user = (req as AuthedRequest).user;
    if (!user) return res.status(401).json({ error: 'Please sign in.' });
    if (!permitted.has(user.role)) {
      return res.status(403).json({ error: 'Your role does not have access to this area.' });
    }
    return next();
  };
}

export const hasRole = (user: SessionUser, group: Role[]) => group.includes(user.role);

/* ------------------------------------------------------------------ */
/* Validation                                                           */
/* ------------------------------------------------------------------ */

type FieldType = 'string' | 'text' | 'email' | 'phone' | 'date' | 'time' | 'number' | 'int' | 'boolean' | 'enum' | 'id';
export interface FieldRule {
  type: FieldType;
  required?: boolean;
  max?: number;
  min?: number;
  values?: readonly string[];
  label?: string;
}
export type Schema = Record<string, FieldRule>;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/**
 * Validates and normalises a request body against a schema.
 * `partial` allows omitted fields (for PATCH updates).
 * Returns only known fields; empty strings become null.
 */
export function validate(body: any, schema: Schema, partial = false): Record<string, any> {
  if (!body || typeof body !== 'object') throw badRequest('A request body is required.');
  const out: Record<string, any> = {};
  const errors: Record<string, string> = {};

  for (const [key, rule] of Object.entries(schema)) {
    const label = rule.label || key.replace(/_/g, ' ');
    const present = Object.prototype.hasOwnProperty.call(body, key);
    let value = body[key];
    if (typeof value === 'string') value = value.trim();
    const empty = value === undefined || value === null || value === '';

    if (empty) {
      if (rule.required && (!partial || present)) errors[key] = `${capitalise(label)} is required.`;
      else if (present) out[key] = rule.type === 'boolean' ? false : null;
      continue;
    }

    switch (rule.type) {
      case 'string':
      case 'text':
      case 'id': {
        if (typeof value !== 'string' && typeof value !== 'number') {
          errors[key] = `${capitalise(label)} must be text.`;
          break;
        }
        const str = String(value);
        const max = rule.max ?? (rule.type === 'text' ? 5000 : rule.type === 'id' ? 64 : 255);
        if (str.length > max) errors[key] = `${capitalise(label)} must be ${max} characters or fewer.`;
        else out[key] = str;
        break;
      }
      case 'email':
        if (typeof value !== 'string' || !EMAIL.test(value) || value.length > 255) {
          errors[key] = `Enter a valid email address.`;
        } else out[key] = value.toLowerCase();
        break;
      case 'phone': {
        const str = String(value);
        if (!/^[+\d][\d\s()-]{6,20}$/.test(str)) errors[key] = `Enter a valid phone number.`;
        else out[key] = str;
        break;
      }
      case 'date':
        if (typeof value !== 'string' || !DATE.test(value) || Number.isNaN(Date.parse(value))) {
          errors[key] = `${capitalise(label)} must be a valid date.`;
        } else out[key] = value;
        break;
      case 'time':
        if (typeof value !== 'string' || !TIME.test(value)) errors[key] = `${capitalise(label)} must be HH:MM.`;
        else out[key] = value;
        break;
      case 'number':
      case 'int': {
        const num = Number(value);
        if (!Number.isFinite(num) || (rule.type === 'int' && !Number.isInteger(num))) {
          errors[key] = `${capitalise(label)} must be a ${rule.type === 'int' ? 'whole ' : ''}number.`;
        } else if (rule.min !== undefined && num < rule.min) {
          errors[key] = `${capitalise(label)} must be at least ${rule.min}.`;
        } else if (rule.max !== undefined && num > rule.max) {
          errors[key] = `${capitalise(label)} must be at most ${rule.max}.`;
        } else out[key] = num;
        break;
      }
      case 'boolean':
        out[key] = value === true || value === 'true' || value === 1 || value === '1';
        break;
      case 'enum':
        if (!rule.values?.includes(String(value))) {
          errors[key] = `${capitalise(label)} must be one of: ${rule.values?.join(', ')}.`;
        } else out[key] = String(value);
        break;
    }
  }

  if (Object.keys(errors).length) {
    throw new HttpError(400, Object.values(errors)[0], { fields: errors });
  }
  return out;
}

const capitalise = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function requireString(value: unknown, label: string): string {
  if (typeof value !== 'string' || !value.trim()) throw badRequest(`${label} is required.`);
  return value.trim();
}

/* ------------------------------------------------------------------ */
/* IDs, numbering, money                                                */
/* ------------------------------------------------------------------ */

export const newId = (prefix: string) => `${prefix}_${randomUUID().replace(/-/g, '').slice(0, 20)}`;

/** Atomically increments a per-school counter and returns a formatted document number. */
export async function nextNumber(key: string, prefix: string, db: Queryable = database) {
  const { rows } = await db.query<{ value: number }>(
    `INSERT INTO counters (key, value) VALUES ($1, 1)
     ON CONFLICT (key) DO UPDATE SET value = counters.value + 1
     RETURNING value;`,
    [key]
  );
  const year = new Date().getFullYear();
  return `${prefix}-${year}-${String(rows[0].value).padStart(5, '0')}`;
}

export const money = (value: unknown) => Math.round(Number(value || 0) * 100) / 100;

/* ------------------------------------------------------------------ */
/* Settings                                                             */
/* ------------------------------------------------------------------ */

export async function getSettings(db: Queryable = database): Promise<Record<string, any>> {
  const { rows } = await db.query<{ key: string; value: string }>('SELECT key, value FROM school_settings;');
  const settings: Record<string, any> = { ...DEFAULT_SETTINGS };
  for (const row of rows) {
    try {
      settings[row.key] = JSON.parse(row.value);
    } catch {
      settings[row.key] = row.value;
    }
  }
  return settings;
}

export async function saveSettings(values: Record<string, unknown>, db: Queryable = database) {
  for (const [key, value] of Object.entries(values)) {
    await db.query(
      `INSERT INTO school_settings (key, value, updated_at) VALUES ($1, $2, CURRENT_TIMESTAMP)
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = CURRENT_TIMESTAMP;`,
      [key, JSON.stringify(value)]
    );
  }
}

export async function currentTerm(db: Queryable = database) {
  const { rows } = await db.query<any>(
    `SELECT * FROM terms ORDER BY is_active DESC, start_date DESC NULLS LAST, created_at DESC LIMIT 1;`
  );
  return rows[0] || null;
}

/* ------------------------------------------------------------------ */
/* Audit                                                                */
/* ------------------------------------------------------------------ */

export async function audit(
  user: SessionUser | { name: string; email?: string },
  action: string,
  entity: string,
  entityId: string | null,
  details: Record<string, unknown> = {},
  db: Queryable = database
) {
  await db.query(
    `INSERT INTO audit_logs (id, action, entity, entity_id, date, actor, details)
     VALUES ($1, $2, $3, $4, $5, $6, $7);`,
    [
      newId('aud'),
      action,
      entity,
      entityId,
      new Date().toISOString().slice(0, 10),
      'email' in user && user.email ? `${user.name} <${user.email}>` : user.name,
      JSON.stringify(details),
    ]
  );
}

/* ------------------------------------------------------------------ */
/* Query helpers                                                        */
/* ------------------------------------------------------------------ */

export function paging(req: Request, defaultLimit = 50) {
  const limit = Math.min(Math.max(Number(req.query.limit) || defaultLimit, 1), 500);
  const page = Math.max(Number(req.query.page) || 1, 1);
  return { limit, offset: (page - 1) * limit, page };
}

export const str = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim() : undefined);

/** Builds `SET a = $1, b = $2` for an UPDATE from a validated object. */
export function updateSet(values: Record<string, any>, startIndex = 1) {
  const keys = Object.keys(values);
  return {
    sql: keys.map((key, i) => `${key} = $${i + startIndex}`).join(', '),
    params: keys.map((key) => values[key]),
    empty: keys.length === 0,
  };
}

export function insertSql(table: string, values: Record<string, any>) {
  const keys = Object.keys(values);
  return {
    sql: `INSERT INTO ${table} (${keys.join(', ')}) VALUES (${keys.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING *;`,
    params: keys.map((key) => values[key]),
  };
}
