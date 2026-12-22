import { Router } from 'express';
import { database } from '../database.js';
import { ROLE_NAMES } from '../invitations.js';
import { POSITIONS, ROLES, allow, audit, badRequest, conflict, currentTerm, forbidden, getSettings, handle, hasRole, money, notFound, saveSettings, validate } from '../lib.js';

export const schoolRouter = Router();

const OWNERSHIP = ['public', 'private', 'faith_based', 'community', 'international'] as const;

/** Official school details live on the platform record (for verification) and in settings. */
const SCHOOL_COLUMNS = `id, name, slug, status, plan, trial_ends_at, created_at, country, county, sub_county, physical_address,
  official_email, official_phone, website, school_type, curriculum, ownership, registration_number, registration_pending,
  knec_code, head_teacher_name, student_estimate, verification_status, verification_notes, verified_at, logo_url,
  contact_name, admin_email`;

/**
 * Full profile of the school: identity and verification, contacts, leadership, key figures,
 * calendar and (for finance and board roles) a finance snapshot. Read-only for the board.
 */
schoolRouter.get(
  '/school/profile',
  allow(ROLES.leadership, ROLES.finance),
  handle(async (req) => {
    const school = (await database.query<any>(`SELECT ${SCHOOL_COLUMNS} FROM public.schools WHERE id = $1;`, [req.user.school_id])).rows[0];
    if (!school) throw notFound('School');
    const settings = await getSettings();

    const leadership = await database.query<any>(
      `SELECT u.id, u.first_name, u.last_name, u.email, u.phone, u.role, u.status, u.job_title, u.last_login_at, u.invited_at,
              ARRAY(SELECT sp.position FROM staff_positions sp JOIN teachers t ON t.id = sp.staff_id WHERE t.user_id = u.id) AS positions,
              ARRAY(SELECT d.name FROM departments d JOIN teachers t ON t.id = d.head_staff_id WHERE t.user_id = u.id) AS departments_led
       FROM users u WHERE (u.role IN ('admin', 'super_admin', 'principal', 'deputy_principal', 'accountant', 'board')
         OR EXISTS (SELECT 1 FROM staff_positions sp JOIN teachers t ON t.id = sp.staff_id WHERE t.user_id = u.id AND sp.position IN ('principal', 'deputy_academics', 'deputy_administration', 'director_of_studies')))
         AND u.status <> 'inactive'
       ORDER BY CASE u.role WHEN 'admin' THEN 0 WHEN 'super_admin' THEN 0 WHEN 'principal' THEN 1 WHEN 'deputy_principal' THEN 2
                WHEN 'accountant' THEN 3 ELSE 4 END, u.first_name;`
    );
    const counts = (
      await database.query<any>(
        `SELECT (SELECT COUNT(*) FROM students WHERE status = 'active') AS students,
                (SELECT COUNT(*) FROM students WHERE status = 'active' AND gender = 'female') AS girls,
                (SELECT COUNT(*) FROM students WHERE status = 'active' AND gender = 'male') AS boys,
                (SELECT COUNT(*) FROM students WHERE status = 'active' AND boarding_status = 'boarder') AS boarders,
                (SELECT COUNT(*) FROM teachers WHERE status = 'active' AND staff_type = 'teaching') AS teachers,
                (SELECT COUNT(*) FROM teachers WHERE status = 'active' AND staff_type <> 'teaching') AS support_staff,
                (SELECT COUNT(*) FROM classes WHERE is_active) AS classes,
                (SELECT COUNT(DISTINCT grade) FROM classes WHERE is_active) AS grades,
                (SELECT COUNT(*) FROM guardians) AS guardians,
                (SELECT COUNT(*) FROM guardians g JOIN users u ON u.id = g.user_id WHERE u.status = 'active') AS parents_on_portal,
                (SELECT ROUND(100.0 * COUNT(*) FILTER (WHERE status IN ('present','late')) / NULLIF(COUNT(*), 0), 1)
                   FROM attendance WHERE date >= to_char(CURRENT_DATE - INTERVAL '30 days', 'YYYY-MM-DD')) AS attendance_30d;`
      )
    ).rows[0];
    const term = await currentTerm();
    const terms = (await database.query<any>(`SELECT id, name, start_date, end_date, is_active FROM terms ORDER BY start_date NULLS LAST, name;`)).rows;

    let finance = null;
    if (hasRole(req.user, ROLES.finance)) {
      const f = (
        await database.query<any>(
          `SELECT COALESCE((SELECT SUM(total) FROM invoices WHERE status = 'issued'), 0) AS billed,
                  COALESCE((SELECT SUM(amount) FROM fee_payments WHERE status = 'completed'), 0) AS collected,
                  COALESCE((SELECT SUM(amount) FROM expenses WHERE spent_on >= date_trunc('year', CURRENT_DATE)), 0) AS expenses_ytd,
                  COALESCE((SELECT SUM(amount) FROM fee_payments WHERE status = 'completed' AND paid_at >= date_trunc('year', CURRENT_DATE)), 0) AS collected_ytd;`
        )
      ).rows[0];
      finance = {
        billed: money(f.billed),
        collected: money(f.collected),
        outstanding: money(Number(f.billed) - Number(f.collected)),
        collection_rate: Number(f.billed) ? Math.round((Number(f.collected) / Number(f.billed)) * 1000) / 10 : null,
        collected_ytd: money(f.collected_ytd),
        expenses_ytd: money(f.expenses_ytd),
      };
    }

    return {
      school: {
        ...school,
        motto: settings.motto,
        logo_url: settings.logo_url || school.logo_url,
        // Settings hold the details printed on documents; fall back to the platform record.
        official_email: school.official_email || settings.email,
        official_phone: school.official_phone || settings.phone,
        physical_address: school.physical_address || settings.address,
        website: school.website || settings.website,
        admissions_link: school.slug ? `/apply/${school.slug}` : null,
      },
      leadership: leadership.rows.map((u: any) => ({
        ...u,
        role_name: ROLE_NAMES[u.role] || u.role,
        position_labels: (u.positions || []).map((p: string) => POSITIONS[p]?.label || p),
      })),
      counts,
      term,
      terms,
      finance,
      currency: settings.currency,
      can_edit: ['admin', 'super_admin', 'principal'].includes(req.user.role),
      can_handover: ['admin', 'super_admin'].includes(req.user.role),
    };
  })
);

/** Updates the school's official details. Changing the registration number re-opens verification. */
schoolRouter.put(
  '/school/details',
  allow(['admin', 'super_admin', 'principal']),
  handle(async (req) => {
    const values = validate(
      req.body,
      {
        name: { type: 'string', max: 200, label: 'school name' },
        registration_number: { type: 'string', max: 64, label: 'registration number' },
        registration_pending: { type: 'boolean' },
        knec_code: { type: 'string', max: 32, label: 'KNEC centre code' },
        ownership: { type: 'enum', values: OWNERSHIP },
        school_type: { type: 'enum', values: ['pre_primary', 'primary', 'junior_secondary', 'secondary', 'mixed', 'college'] },
        curriculum: { type: 'string', max: 64 },
        county: { type: 'string', max: 128 },
        sub_county: { type: 'string', max: 128 },
        physical_address: { type: 'text', max: 500, label: 'physical address' },
        official_email: { type: 'email', label: 'school email' },
        official_phone: { type: 'phone', label: 'school phone' },
        website: { type: 'string', max: 255 },
        head_teacher_name: { type: 'string', max: 255, label: 'head teacher' },
      },
      true
    );
    if (values.name === null) throw badRequest('The school name cannot be empty.');
    const before = (await database.query<any>('SELECT registration_number, verification_status FROM public.schools WHERE id = $1;', [req.user.school_id])).rows[0];
    const keys = Object.keys(values);
    if (!keys.length) return { success: true };

    const regChanged = values.registration_number !== undefined && (values.registration_number || null) !== (before?.registration_number || null);
    const reverify = regChanged && before?.verification_status === 'verified';
    await database.query(
      `UPDATE public.schools SET ${keys.map((k, i) => `${k} = $${i + 1}`).join(', ')},
         ${reverify ? `verification_status = 'pending', verification_notes = 'Registration number changed — re-verification needed.',` : ''}
         updated_at = CURRENT_TIMESTAMP
       WHERE id = $${keys.length + 1};`,
      [...keys.map((k) => values[k]), req.user.school_id]
    );
    // Keep the details printed on report cards and receipts in step.
    const mirror: Record<string, unknown> = {};
    if (values.name) mirror.school_name = values.name;
    if (values.official_email !== undefined) mirror.email = values.official_email || '';
    if (values.official_phone !== undefined) mirror.phone = values.official_phone || '';
    if (values.physical_address !== undefined) mirror.address = values.physical_address || '';
    if (values.website !== undefined) mirror.website = values.website || '';
    if (values.curriculum) mirror.curriculum = values.curriculum;
    if (Object.keys(mirror).length) await saveSettings(mirror);
    await audit(req.user, 'SCHOOL_DETAILS_UPDATED', 'settings', req.user.school_id, { fields: keys, reverification: reverify });
    return { success: true, reverification: reverify };
  })
);

/**
 * Hands administration over to another person (for example when the head teacher or school
 * administrator changes). The current administrator chooses what happens to their own access.
 */
schoolRouter.post(
  '/school/handover',
  allow(['admin', 'super_admin']),
  handle(async (req) => {
    const values = validate(req.body, {
      user_id: { type: 'id', required: true, label: 'new administrator' },
      my_new_role: { type: 'enum', required: true, values: ['admin', 'principal', 'deputy_principal', 'teacher', 'accountant', 'staff', 'board', 'leave'] },
    });
    if (values.user_id === req.user.id) throw badRequest('Choose someone other than yourself.');
    const target = (await database.query<any>('SELECT id, first_name, last_name, email, phone, role, status FROM users WHERE id = $1;', [values.user_id])).rows[0];
    if (!target) throw notFound('Person');
    if (['parent', 'student'].includes(target.role)) throw forbidden('Administration can only be handed to a member of staff or the board.');
    if (target.status !== 'active') {
      throw conflict(`${target.first_name} needs to accept their invitation before they can take over administration.`);
    }

    await database.transaction(async (tx) => {
      await tx.query(`UPDATE users SET role = 'admin', updated_at = CURRENT_TIMESTAMP WHERE id = $1;`, [target.id]);
      if (values.my_new_role === 'leave') {
        await tx.query(`UPDATE users SET status = 'suspended', updated_at = CURRENT_TIMESTAMP WHERE id = $1;`, [req.user.id]);
      } else if (values.my_new_role !== 'admin') {
        await tx.query(`UPDATE users SET role = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2;`, [values.my_new_role, req.user.id]);
      }
      // The platform's primary contact for the school follows the administrator.
      await tx.query(
        `UPDATE public.schools SET contact_name = $1, admin_email = COALESCE($2, admin_email), updated_at = CURRENT_TIMESTAMP WHERE id = $3;`,
        [`${target.first_name} ${target.last_name}`, target.email, req.user.school_id]
      );
      await audit(
        req.user,
        'ADMINISTRATION_HANDED_OVER',
        'users',
        target.id,
        { to: `${target.first_name} ${target.last_name}`, previous_admin_now: values.my_new_role },
        tx
      );
    });
    return {
      success: true,
      new_admin: `${target.first_name} ${target.last_name}`,
      signed_out: values.my_new_role !== 'admin',
    };
  })
);

