import { Router } from 'express';
import { database } from '../database.js';
import { assertStudentAccess, linkedStudentIds } from '../auth.js';
import {
  AuthedRequest,
  Capability,
  allowOr,
  ROLES,
  Role,
  Schema,
  allow,
  audit,
  badRequest,
  conflict,
  forbidden,
  currentTerm,
  getSettings,
  handle,
  hasRole,
  insertSql,
  money,
  newId,
  notFound,
  paging,
  saveSettings,
  str,
  updateSet,
  validate,
} from '../lib.js';
import { BALANCE_SQL } from './people.js';
import { teacherProfileId } from './academics.js';

export const operationsRouter = Router();

/* ================================================================== */
/* Generic CRUD for simple registers                                    */
/* ================================================================== */

function crud(options: {
  path: string;
  table: string;
  prefix: string;
  schema: Schema;
  read: Role[];
  write: Role[];
  /** Responsibilities that also grant access (e.g. Discipline master → discipline register). */
  readCaps?: Capability[];
  writeCaps?: Capability[];
  list: string; // SELECT ... (must alias main table as x)
  order: string;
  entity: string;
  stamp?: string; // column to fill with the actor's name
  filters?: string[]; // query params mapped to x.<param>
  /** Extra row-level restriction for the signed-in user. */
  scope?: (user: AuthedRequest['user']) => { sql: string; params: any[] } | null;
}) {
  operationsRouter.get(
    `/${options.path}`,
    allowOr(options.read, [...(options.readCaps || []), ...(options.writeCaps || [])]),
    handle(async (req) => {
      const params: any[] = [];
      const where: string[] = [];
      const scoped = options.scope?.(req.user);
      if (scoped) {
        params.push(...scoped.params);
        where.push(scoped.sql);
      }
      for (const key of options.filters || []) {
        if (str(req.query[key])) {
          params.push(req.query[key]);
          where.push(`x.${key} = $${params.length}`);
        }
      }
      const { limit, offset } = paging(req, 200);
      const { rows } = await database.query(
        `${options.list} ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY ${options.order} LIMIT ${limit} OFFSET ${offset};`,
        params
      );
      return { items: rows };
    })
  );
  operationsRouter.post(
    `/${options.path}`,
    allowOr(options.write, options.writeCaps || []),
    handle(async (req, res) => {
      const values = validate(req.body, options.schema);
      const record: Record<string, any> = { ...values, id: newId(options.prefix) };
      if (options.stamp) record[options.stamp] = req.user.name;
      const insert = insertSql(options.table, record);
      const { rows } = await database.query(insert.sql, insert.params);
      await audit(req.user, `${options.entity.toUpperCase()}_CREATED`, options.entity, record.id);
      res.status(201);
      return { item: rows[0] };
    })
  );
  operationsRouter.patch(
    `/${options.path}/:id`,
    allowOr(options.write, options.writeCaps || []),
    handle(async (req) => {
      const values = validate(req.body, options.schema, true);
      const set = updateSet(values);
      if (set.empty) return { success: true };
      const { rows } = await database.query(`UPDATE ${options.table} SET ${set.sql} WHERE id = $${set.params.length + 1} RETURNING *;`, [
        ...set.params,
        req.params.id,
      ]);
      if (!rows[0]) throw notFound();
      await audit(req.user, `${options.entity.toUpperCase()}_UPDATED`, options.entity, String(req.params.id));
      return { item: rows[0] };
    })
  );
  operationsRouter.delete(
    `/${options.path}/:id`,
    allowOr(options.write, options.writeCaps || []),
    handle(async (req) => {
      const { rows } = await database.query(`DELETE FROM ${options.table} WHERE id = $1 RETURNING id;`, [req.params.id]);
      if (!rows[0]) throw notFound();
      await audit(req.user, `${options.entity.toUpperCase()}_DELETED`, options.entity, String(req.params.id));
      return { success: true };
    })
  );
}

/* ================================================================== */
/* Settings                                                             */
/* ================================================================== */

const SETTING_KEYS: Schema = {
  school_name: { type: 'string', max: 200 },
  motto: { type: 'string', max: 255 },
  address: { type: 'text', max: 500 },
  phone: { type: 'phone' },
  email: { type: 'email' },
  website: { type: 'string', max: 255 },
  logo_url: { type: 'string', max: 1000 },
  country: { type: 'string', max: 64 },
  currency: { type: 'enum', values: ['KES', 'UGX', 'TZS', 'RWF', 'NGN', 'GHS', 'ZAR', 'USD', 'GBP', 'EUR'] },
  timezone: { type: 'string', max: 64 },
  curriculum: { type: 'string', max: 64 },
  primary_color: { type: 'string', max: 16 },
  admission_prefix: { type: 'string', max: 12 },
  invoice_prefix: { type: 'string', max: 12 },
  receipt_prefix: { type: 'string', max: 12 },
  library_loan_days: { type: 'int', min: 1, max: 120 },
  library_daily_fine: { type: 'number', min: 0, max: 10000 },
  admissions_open: { type: 'boolean' },
  mpesa_paybill: { type: 'string', max: 32 },
  bank_details: { type: 'text', max: 1000 },
};

operationsRouter.get(
  '/settings',
  allow(ROLES.staff),
  handle(async () => {
    const settings = await getSettings();
    return { settings };
  })
);

operationsRouter.put(
  '/settings',
  allow(['admin', 'super_admin', 'principal']),
  handle(async (req) => {
    const values = validate(req.body, SETTING_KEYS, true);
    if (values.primary_color && !/^#[0-9a-f]{6}$/i.test(values.primary_color)) throw badRequest('Colour must be a hex value like #1f4d3a.');
    if (values.logo_url && !/^https:\/\//i.test(values.logo_url)) throw badRequest('Logo URL must start with https://');
    if (Array.isArray(req.body?.grading_scale)) {
      const scale = req.body.grading_scale.map((band: any) =>
        validate(band, {
          min: { type: 'number', required: true, min: 0, max: 100 },
          grade: { type: 'string', required: true, max: 8 },
          cbc: { type: 'enum', values: ['EE', 'ME', 'AE', 'BE'] },
          remark: { type: 'string', max: 128 },
        })
      );
      if (!scale.some((b: any) => b.min === 0)) throw badRequest('The grading scale needs a band starting at 0.');
      values.grading_scale = scale.sort((a: any, b: any) => b.min - a.min);
    }
    await saveSettings(values);
    if (values.school_name || values.logo_url !== undefined) {
      await database.query(
        `UPDATE public.schools SET name = COALESCE($1, name), logo_url = COALESCE($2, logo_url), updated_at = CURRENT_TIMESTAMP WHERE id = $3;`,
        [values.school_name || null, values.logo_url || null, req.user.school_id]
      );
    }
    await audit(req.user, 'SETTINGS_UPDATED', 'settings', null, { keys: Object.keys(values) });
    return { settings: await getSettings() };
  })
);

/* ================================================================== */
/* Onboarding                                                           */
/* ================================================================== */

operationsRouter.get(
  '/onboarding',
  allow(ROLES.leadership),
  handle(async (req) => {
    const settings = await getSettings();
    const { rows } = await database.query<any>(
      `SELECT (SELECT COUNT(*) FROM terms) AS terms,
              (SELECT COUNT(*) FROM classes WHERE is_active) AS classes,
              (SELECT COUNT(*) FROM subjects) AS subjects,
              (SELECT COUNT(*) FROM teachers) AS staff,
              (SELECT COUNT(*) FROM teacher_assignments) AS assignments,
              (SELECT COUNT(*) FROM students) AS students,
              (SELECT COUNT(*) FROM fee_structures) AS fee_structures,
              (SELECT COUNT(*) FROM guardians WHERE user_id IS NOT NULL) AS parent_logins,
              (SELECT COUNT(*) FROM users WHERE role NOT IN ('parent', 'student')) AS staff_logins;`
    );
    const c = rows[0];
    const school = await database.query<any>('SELECT onboarding_completed, slug FROM public.schools WHERE id = $1;', [req.user.school_id]);
    const steps = [
      { id: 'profile', title: 'Complete your school profile', description: 'Motto, contacts and address for report cards and receipts.', done: Boolean(settings.address && settings.phone), link: '/app/settings' },
      { id: 'calendar', title: 'Confirm the academic calendar', description: 'Check the terms we created for you and set the current one.', done: Number(c.terms) > 0, link: '/app/settings?tab=academic' },
      { id: 'classes', title: 'Create classes and streams', description: 'Add every grade and stream your school runs.', done: Number(c.classes) > 0, link: '/app/classes' },
      { id: 'team', title: 'Invite your team', description: 'Send teachers, the bursar and other staff a personal link to set up their account.', done: Number(c.staff_logins) > 1, link: '/app/staff?invite=1' },
      { id: 'assignments', title: 'Assign teachers to subjects', description: 'Who teaches which subject in which class.', done: Number(c.assignments) > 0, link: '/app/classes' },
      { id: 'students', title: 'Enrol or import students', description: 'Add learners one by one or upload a spreadsheet.', done: Number(c.students) > 0, link: '/app/students' },
      { id: 'fees', title: 'Set up fee structures', description: 'Define term fees and bill every student in one click.', done: Number(c.fee_structures) > 0, link: '/app/finance?tab=structures' },
      { id: 'parents', title: 'Invite parents to the portal', description: 'Parents are invited automatically when you enrol a learner — or invite them all at once.', done: Number(c.parent_logins) > 0, link: '/app/guardians' },
    ];
    return {
      steps,
      completed: steps.filter((s) => s.done).length,
      dismissed: Boolean(school.rows[0]?.onboarding_completed),
      admissions_link: school.rows[0]?.slug ? `/apply/${school.rows[0].slug}` : null,
    };
  })
);

operationsRouter.post(
  '/onboarding/dismiss',
  allow(ROLES.leadership),
  handle(async (req) => {
    await database.query('UPDATE public.schools SET onboarding_completed = TRUE WHERE id = $1;', [req.user.school_id]);
    return { success: true };
  })
);

/* ================================================================== */
/* Dashboard                                                            */
/* ================================================================== */

async function upcomingEvents(audience: string[]) {
  const { rows } = await database.query(
    `SELECT id, title, category, start_date, end_date, location FROM events
     WHERE COALESCE(end_date, start_date) >= CURRENT_DATE AND audience = ANY($1)
     ORDER BY start_date LIMIT 6;`,
    [audience]
  );
  return rows;
}

async function recentAnnouncements(audience: string[]) {
  const { rows } = await database.query(
    `SELECT id, title, body, priority, is_pinned, published_at, author FROM announcements
     WHERE audience = ANY($1) AND (expires_at IS NULL OR expires_at >= CURRENT_DATE)
     ORDER BY is_pinned DESC, published_at DESC LIMIT 5;`,
    [audience]
  );
  return rows;
}

operationsRouter.get(
  '/dashboard',
  handle(async (req) => {
    const user = req.user;
    const today = new Date().toISOString().slice(0, 10);
    const settings = await getSettings();
    const term = await currentTerm();

    if (user.role === 'parent' || user.role === 'student') {
      const ids = await linkedStudentIds(user);
      const children = ids.length
        ? (
            await database.query(
              `SELECT s.id, s.first_name, s.last_name, s.student_id, s.avatar_url, c.title AS class_name, (${BALANCE_SQL}) AS balance,
                      (SELECT ROUND(100.0 * COUNT(*) FILTER (WHERE a.status IN ('present','late')) / NULLIF(COUNT(*), 0), 1)
                       FROM attendance a WHERE a.student_id = s.id) AS attendance_rate,
                      (SELECT ROUND(AVG(r.percentage), 1) FROM results r WHERE r.student_id = s.id AND r.term_id = $2) AS term_average,
                      (SELECT COUNT(*) FROM assessments a2 LEFT JOIN assignment_submissions sb ON sb.assessment_id = a2.id AND sb.student_id = s.id
                       WHERE a2.class_id = s.class_id AND a2.is_published AND a2.due_date >= $3 AND sb.id IS NULL
                         AND a2.assessment_type IN ('HOMEWORK','PROJECT','PRACTICAL')) AS assignments_due
               FROM students s LEFT JOIN classes c ON c.id = s.class_id WHERE s.id = ANY($1) ORDER BY s.first_name;`,
              [ids, term?.id ?? null, today]
            )
          ).rows
        : [];
      const audience = ['all', user.role === 'parent' ? 'parents' : 'students'];
      return {
        role: user.role,
        term,
        currency: settings.currency,
        children,
        announcements: await recentAnnouncements(audience),
        events: await upcomingEvents(audience),
        payment: { paybill: settings.mpesa_paybill || null, bank_details: settings.bank_details || null },
      };
    }

    if (user.role === 'teacher') {
      const teacherId = await teacherProfileId(user);
      const classes = await database.query(
        `SELECT c.id, c.title, c.grade, (c.class_teacher_id = $1) AS is_class_teacher,
                (SELECT COUNT(*) FROM students s WHERE s.class_id = c.id AND s.status = 'active') AS students,
                EXISTS (SELECT 1 FROM attendance a WHERE a.class_id = c.id AND a.date = $2) AS register_done
         FROM classes c WHERE c.is_active AND (c.class_teacher_id = $1 OR c.id IN (SELECT class_id FROM teacher_assignments WHERE teacher_id = $1 AND is_active))
         ORDER BY c.grade, c.title;`,
        [teacherId, today]
      );
      const weekday = ((new Date().getDay() + 6) % 7) + 1;
      const lessons = await database.query(
        `SELECT e.id, p.name AS period, p.start_time, p.end_time, s.name AS subject, c.title AS class_name, e.room
         FROM timetable_entries e JOIN timetable_periods p ON p.id = e.period_id
         JOIN classes c ON c.id = e.class_id LEFT JOIN subjects s ON s.id = e.subject_id
         WHERE e.teacher_id = $1 AND e.day_of_week = $2 ORDER BY p.sort_order;`,
        [teacherId, weekday]
      );
      const marking = await database.query(
        `SELECT a.id, a.title, c.title AS class_name, s.name AS subject_name, a.due_date,
                (SELECT COUNT(*) FROM students st WHERE st.class_id = a.class_id AND st.status = 'active') AS students,
                (SELECT COUNT(*) FROM results r WHERE r.assessment_id = a.id) AS marked
         FROM assessments a JOIN classes c ON c.id = a.class_id JOIN subjects s ON s.id = a.subject_id
         WHERE (a.class_id, a.subject_id) IN (SELECT class_id, subject_id FROM teacher_assignments WHERE teacher_id = $1 AND is_active)
         ORDER BY a.created_at DESC LIMIT 8;`,
        [teacherId]
      );
      return {
        role: user.role,
        term,
        classes: classes.rows,
        lessons_today: lessons.rows,
        marking: marking.rows,
        announcements: await recentAnnouncements(['all', 'staff']),
        events: await upcomingEvents(['all', 'staff']),
      };
    }

    // Leadership, accountant and other staff.
    const counts = await database.query<any>(
      `SELECT (SELECT COUNT(*) FROM students WHERE status = 'active') AS students,
              (SELECT COUNT(*) FROM students WHERE status = 'active' AND gender = 'male') AS boys,
              (SELECT COUNT(*) FROM students WHERE status = 'active' AND gender = 'female') AS girls,
              (SELECT COUNT(*) FROM teachers WHERE status = 'active') AS staff,
              (SELECT COUNT(*) FROM teachers WHERE status = 'active' AND staff_type = 'teaching') AS teachers,
              (SELECT COUNT(*) FROM classes WHERE is_active) AS classes,
              (SELECT COUNT(*) FROM admission_applications WHERE status IN ('submitted','reviewing','interview')) AS pending_admissions,
              (SELECT COUNT(*) FROM students WHERE status = 'active' AND admission_date >= CURRENT_DATE - INTERVAL '30 days') AS new_students;`
    );
    const attendance = await database.query<any>(
      `SELECT COUNT(*) AS marked, COUNT(*) FILTER (WHERE status IN ('present','late')) AS attended,
              COUNT(*) FILTER (WHERE status = 'absent') AS absent,
              COUNT(DISTINCT class_id) AS registers_done
       FROM attendance WHERE date = $1;`,
      [today]
    );
    const trend = await database.query(
      `SELECT date, ROUND(100.0 * COUNT(*) FILTER (WHERE status IN ('present','late')) / NULLIF(COUNT(*), 0), 1) AS rate
       FROM attendance WHERE date >= $1 GROUP BY date ORDER BY date;`,
      [new Date(Date.now() - 21 * 86_400_000).toISOString().slice(0, 10)]
    );
    const enrolment = await database.query(
      `SELECT COALESCE(c.grade, 'Unassigned') AS grade, COUNT(*) AS students
       FROM students s LEFT JOIN classes c ON c.id = s.class_id WHERE s.status = 'active'
       GROUP BY 1 ORDER BY 1;`
    );
    const showFinance = hasRole(user, ROLES.finance);
    const finance = showFinance
      ? (
          await database.query<any>(
            `SELECT COALESCE((SELECT SUM(total) FROM invoices WHERE status = 'issued'), 0) AS billed,
                    COALESCE((SELECT SUM(amount) FROM fee_payments WHERE status = 'completed'), 0) AS collected,
                    COALESCE((SELECT SUM(amount) FROM fee_payments WHERE status = 'completed' AND paid_at >= date_trunc('month', CURRENT_DATE)), 0) AS collected_month,
                    COALESCE((SELECT SUM(amount) FROM fee_payments WHERE status = 'completed' AND paid_at = CURRENT_DATE), 0) AS collected_today`
          )
        ).rows[0]
      : null;
    const recentPayments = showFinance
      ? (
          await database.query(
            `SELECT p.id, p.receipt_no, p.amount, p.method, p.paid_at, s.first_name || ' ' || s.last_name AS student_name
             FROM fee_payments p JOIN students s ON s.id = p.student_id WHERE p.status = 'completed'
             ORDER BY p.created_at DESC LIMIT 6;`
          )
        ).rows
      : [];
    const activity = hasRole(user, ROLES.leadership)
      ? (await database.query(`SELECT id, action, entity, actor, created_at FROM audit_logs ORDER BY created_at DESC LIMIT 8;`)).rows
      : [];
    const c = counts.rows[0];
    const a = attendance.rows[0];
    return {
      role: user.role,
      term,
      currency: settings.currency,
      counts: c,
      attendance_today: {
        marked: Number(a.marked),
        attended: Number(a.attended),
        absent: Number(a.absent),
        registers_done: Number(a.registers_done),
        rate: Number(a.marked) ? Math.round((Number(a.attended) / Number(a.marked)) * 1000) / 10 : null,
      },
      attendance_trend: trend.rows,
      enrolment_by_grade: enrolment.rows,
      finance: finance && {
        billed: money(finance.billed),
        collected: money(finance.collected),
        outstanding: money(Number(finance.billed) - Number(finance.collected)),
        collected_month: money(finance.collected_month),
        collected_today: money(finance.collected_today),
        collection_rate: Number(finance.billed) ? Math.round((Number(finance.collected) / Number(finance.billed)) * 1000) / 10 : null,
      },
      recent_payments: recentPayments,
      activity,
      announcements: await recentAnnouncements(['all', 'staff']),
      events: await upcomingEvents(['all', 'staff']),
    };
  })
);

/* ================================================================== */
/* Global search                                                        */
/* ================================================================== */

operationsRouter.get(
  '/search',
  allow(ROLES.staff),
  handle(async (req) => {
    const q = str(req.query.q);
    if (!q || q.length < 2) return { results: [] };
    const like = `%${q.toLowerCase()}%`;
    const students = await database.query<any>(
      `SELECT s.id, s.first_name || ' ' || s.last_name AS title, s.student_id || COALESCE(' · ' || c.title, '') AS subtitle
       FROM students s LEFT JOIN classes c ON c.id = s.class_id
       WHERE LOWER(s.first_name || ' ' || s.last_name) LIKE $1 OR LOWER(s.student_id) LIKE $1 LIMIT 6;`,
      [like]
    );
    const staff = await database.query<any>(
      `SELECT id, first_name || ' ' || last_name AS title, COALESCE(job_title, staff_type) AS subtitle FROM teachers
       WHERE LOWER(first_name || ' ' || last_name) LIKE $1 OR LOWER(staff_id) LIKE $1 LIMIT 4;`,
      [like]
    );
    const guardians = await database.query<any>(
      `SELECT id, first_name || ' ' || last_name AS title, phone AS subtitle FROM guardians
       WHERE LOWER(first_name || ' ' || last_name) LIKE $1 OR phone LIKE $1 LIMIT 4;`,
      [like]
    );
    return {
      results: [
        ...students.rows.map((r) => ({ ...r, type: 'student', link: `/app/students/${r.id}` })),
        ...staff.rows.map((r) => ({ ...r, type: 'staff', link: `/app/staff/${r.id}` })),
        ...guardians.rows.map((r) => ({ ...r, type: 'guardian', link: `/app/guardians?focus=${r.id}` })),
      ],
    };
  })
);

/* ================================================================== */
/* Announcements                                                        */
/* ================================================================== */

operationsRouter.get(
  '/announcements',
  handle(async (req) => {
    const audience = hasRole(req.user, ROLES.staff)
      ? ['all', 'staff', 'parents', 'students']
      : ['all', req.user.role === 'parent' ? 'parents' : 'students'];
    const visibleToStaffOnly = hasRole(req.user, ROLES.staff) && !hasRole(req.user, ROLES.leadership) ? ['all', 'staff'] : audience;
    const { rows } = await database.query(
      `SELECT * FROM announcements WHERE audience = ANY($1) AND (expires_at IS NULL OR expires_at >= CURRENT_DATE OR $2)
       ORDER BY is_pinned DESC, published_at DESC LIMIT 200;`,
      [hasRole(req.user, ROLES.leadership) ? audience : visibleToStaffOnly, hasRole(req.user, ROLES.leadership)]
    );
    return { announcements: rows };
  })
);

const announcementSchema: Schema = {
  title: { type: 'string', required: true, max: 255 },
  body: { type: 'text', required: true, max: 10000 },
  audience: { type: 'enum', values: ['all', 'staff', 'parents', 'students'] },
  priority: { type: 'enum', values: ['normal', 'important', 'urgent'] },
  is_pinned: { type: 'boolean' },
  expires_at: { type: 'date' },
};

operationsRouter.post(
  '/announcements',
  allowOr(ROLES.leadership, ['communications']),
  handle(async (req, res) => {
    const values = validate(req.body, announcementSchema);
    const record: Record<string, any> = { ...values, id: newId('ann'), author: req.user.name, audience: values.audience || 'all', priority: values.priority || 'normal' };
    const insert = insertSql('announcements', record);
    const { rows } = await database.query(insert.sql, insert.params);
    await audit(req.user, 'ANNOUNCEMENT_PUBLISHED', 'announcements', record.id, { audience: record.audience });

    // Optionally also notify parents by SMS.
    if (req.body?.send_sms === true && (record.audience === 'all' || record.audience === 'parents')) {
      await queueMessages(req.user.name, 'sms', 'parents', null, `${record.title}: ${record.body}`.slice(0, 459), null);
    }
    res.status(201);
    return { announcement: rows[0] };
  })
);

operationsRouter.patch(
  '/announcements/:id',
  allowOr(ROLES.leadership, ['communications']),
  handle(async (req) => {
    const values = validate(req.body, announcementSchema, true);
    const set = updateSet(values);
    if (set.empty) return { success: true };
    const { rows } = await database.query(`UPDATE announcements SET ${set.sql} WHERE id = $${set.params.length + 1} RETURNING *;`, [
      ...set.params,
      req.params.id,
    ]);
    if (!rows[0]) throw notFound('Announcement');
    return { announcement: rows[0] };
  })
);

operationsRouter.delete(
  '/announcements/:id',
  allowOr(ROLES.leadership, ['communications']),
  handle(async (req) => {
    await database.query('DELETE FROM announcements WHERE id = $1;', [req.params.id]);
    return { success: true };
  })
);

/* ================================================================== */
/* Messaging (SMS / email outbox)                                       */
/* ================================================================== */

async function queueMessages(
  actor: string,
  channel: 'sms' | 'email',
  audience: string,
  classId: string | null,
  body: string,
  subject: string | null
) {
  let recipients: Array<{ address: string; name: string }> = [];
  const field = channel === 'sms' ? 'phone' : 'email';
  if (audience === 'parents' || audience === 'class_parents' || audience === 'fee_defaulters') {
    const params: any[] = [];
    let filter = `s.status = 'active'`;
    if (audience === 'class_parents') {
      if (!classId) throw badRequest('Choose a class.');
      params.push(classId);
      filter += ` AND s.class_id = $1`;
    }
    if (audience === 'fee_defaulters') filter += ` AND (${BALANCE_SQL}) > 0`;
    const { rows } = await database.query<any>(
      `SELECT DISTINCT g.${field} AS address, g.first_name || ' ' || g.last_name AS name
       FROM guardians g JOIN student_guardians sg ON sg.guardian_id = g.id JOIN students s ON s.id = sg.student_id
       WHERE ${filter} AND g.${field} IS NOT NULL AND g.${field} <> '';`,
      params
    );
    recipients = rows;
  } else if (audience === 'staff') {
    const { rows } = await database.query<any>(
      `SELECT ${field} AS address, first_name || ' ' || last_name AS name FROM teachers
       WHERE status = 'active' AND ${field} IS NOT NULL AND ${field} <> '';`
    );
    recipients = rows;
  } else {
    throw badRequest('Choose who should receive this message.');
  }
  if (!recipients.length) throw badRequest(`No recipients with a ${channel === 'sms' ? 'phone number' : 'email address'} were found.`);

  const batchId = newId('bat');
  await database.transaction(async (tx) => {
    for (const r of recipients) {
      await tx.query(
        `INSERT INTO message_outbox (id, channel, recipient, recipient_name, subject, body, batch_id, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8);`,
        [newId('msg'), channel, r.address, r.name, subject, body, batchId, actor]
      );
    }
  });
  return { batch_id: batchId, recipients: recipients.length };
}

/** Sends queued SMS through Africa's Talking when credentials are configured. */
async function deliverQueued(batchId: string) {
  const username = process.env.AT_USERNAME;
  const apiKey = process.env.AT_API_KEY;
  if (!username || !apiKey) return { delivered: 0, configured: false };
  const { rows } = await database.query<any>(
    `SELECT id, recipient, body FROM message_outbox WHERE batch_id = $1 AND status = 'queued' AND channel = 'sms';`,
    [batchId]
  );
  const endpoint = username === 'sandbox'
    ? 'https://api.sandbox.africastalking.com/version1/messaging'
    : 'https://api.africastalking.com/version1/messaging';
  let delivered = 0;
  for (const message of rows) {
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { apiKey, Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          username,
          to: message.recipient.replace(/\s+/g, ''),
          message: message.body,
          ...(process.env.AT_SENDER_ID ? { from: process.env.AT_SENDER_ID } : {}),
        }),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      await database.query(`UPDATE message_outbox SET status = 'sent', sent_at = CURRENT_TIMESTAMP WHERE id = $1;`, [message.id]);
      delivered += 1;
    } catch (error: any) {
      await database.query(`UPDATE message_outbox SET status = 'failed', error = $1 WHERE id = $2;`, [String(error.message).slice(0, 500), message.id]);
    }
  }
  return { delivered, configured: true };
}

operationsRouter.get(
  '/messages',
  allow(ROLES.leadership, ROLES.finance),
  handle(async () => {
    const { rows } = await database.query(
      `SELECT batch_id, channel, MIN(subject) AS subject, MIN(body) AS body, MIN(created_by) AS created_by, MIN(created_at) AS created_at,
              COUNT(*) AS recipients,
              COUNT(*) FILTER (WHERE status = 'sent') AS sent,
              COUNT(*) FILTER (WHERE status = 'failed') AS failed,
              COUNT(*) FILTER (WHERE status = 'queued') AS queued
       FROM message_outbox GROUP BY batch_id, channel ORDER BY MIN(created_at) DESC LIMIT 100;`
    );
    return { batches: rows, sms_configured: Boolean(process.env.AT_USERNAME && process.env.AT_API_KEY) };
  })
);

operationsRouter.post(
  '/messages',
  allow(ROLES.leadership, ROLES.finance),
  handle(async (req, res) => {
    const values = validate(req.body, {
      channel: { type: 'enum', required: true, values: ['sms', 'email'] },
      audience: { type: 'enum', required: true, values: ['parents', 'class_parents', 'fee_defaulters', 'staff'] },
      class_id: { type: 'id' },
      subject: { type: 'string', max: 255 },
      body: { type: 'text', required: true, max: 1600, label: 'message' },
    });
    if (values.audience === 'fee_defaulters' && !hasRole(req.user, ROLES.finance)) {
      throw badRequest('Only finance staff can message fee defaulters.');
    }
    // Bulk messaging unlocks after verification, so unverified accounts can't be used for spam.
    const verification = await database.query<{ verification_status: string }>(
      'SELECT verification_status FROM public.schools WHERE id = $1;',
      [req.user.school_id]
    );
    if (verification.rows[0]?.verification_status !== 'verified') {
      throw forbidden('Bulk SMS and email unlock once your school has been verified. This usually takes one working day.');
    }
    const queued = await queueMessages(req.user.name, values.channel, values.audience, values.class_id, values.body, values.subject);
    const delivery = values.channel === 'sms' ? await deliverQueued(queued.batch_id) : { delivered: 0, configured: false };
    await audit(req.user, 'MESSAGES_QUEUED', 'messages', queued.batch_id, { ...queued, channel: values.channel, audience: values.audience });
    res.status(201);
    return { ...queued, ...delivery };
  })
);

/* ================================================================== */
/* Calendar, welfare, transport, boarding                               */
/* ================================================================== */

crud({
  path: 'events',
  table: 'events',
  prefix: 'evt',
  entity: 'events',
  read: ROLES.everyone,
  write: ROLES.leadership,
  writeCaps: ['events'],
  stamp: 'created_by',
  list: 'SELECT x.* FROM events x',
  order: 'x.start_date',
  filters: ['category'],
  // Parents and students only see events meant for them.
  scope: (user) =>
    hasRole(user, ROLES.staff) ? null : { sql: 'x.audience = ANY($1)', params: [['all', user.role === 'parent' ? 'parents' : 'students']] },
  schema: {
    title: { type: 'string', required: true, max: 255 },
    description: { type: 'text', max: 5000 },
    category: { type: 'enum', values: ['academic', 'exam', 'holiday', 'meeting', 'sports', 'cultural', 'other'] },
    start_date: { type: 'date', required: true, label: 'start date' },
    end_date: { type: 'date' },
    location: { type: 'string', max: 255 },
    audience: { type: 'enum', values: ['all', 'staff', 'parents', 'students'] },
  },
});

crud({
  path: 'discipline',
  table: 'discipline_records',
  prefix: 'dsc',
  entity: 'discipline',
  read: ROLES.staff,
  write: ROLES.academic,
  writeCaps: ['discipline'],
  stamp: 'reported_by',
  list: `SELECT x.*, s.first_name || ' ' || s.last_name AS student_name, s.student_id AS admission_no, c.title AS class_name
         FROM discipline_records x JOIN students s ON s.id = x.student_id LEFT JOIN classes c ON c.id = s.class_id`,
  order: 'x.incident_date DESC, x.created_at DESC',
  filters: ['student_id', 'severity'],
  schema: {
    student_id: { type: 'id', required: true, label: 'student' },
    incident_date: { type: 'date' },
    category: { type: 'string', required: true, max: 64 },
    severity: { type: 'enum', values: ['minor', 'moderate', 'major'] },
    description: { type: 'text', required: true, max: 5000 },
    action_taken: { type: 'text', max: 5000 },
    parent_notified: { type: 'boolean' },
  },
});

crud({
  path: 'clinic',
  table: 'clinic_visits',
  prefix: 'cln',
  entity: 'clinic',
  read: ROLES.welfare,
  write: ROLES.welfare,
  writeCaps: ['welfare'],
  stamp: 'attended_by',
  list: `SELECT x.*, s.first_name || ' ' || s.last_name AS student_name, s.student_id AS admission_no, c.title AS class_name, s.allergies
         FROM clinic_visits x JOIN students s ON s.id = x.student_id LEFT JOIN classes c ON c.id = s.class_id`,
  order: 'x.visit_date DESC, x.created_at DESC',
  filters: ['student_id'],
  schema: {
    student_id: { type: 'id', required: true, label: 'student' },
    visit_date: { type: 'date' },
    complaint: { type: 'text', required: true, max: 2000 },
    treatment: { type: 'text', max: 2000 },
    referred: { type: 'boolean' },
    sent_home: { type: 'boolean' },
  },
});

crud({
  path: 'transport-routes',
  table: 'transport_routes',
  prefix: 'trn',
  entity: 'transport',
  read: ROLES.staff,
  write: ROLES.leadership,
  list: `SELECT x.*, (SELECT COUNT(*) FROM students s WHERE s.transport_route_id = x.id AND s.status = 'active') AS students
         FROM transport_routes x`,
  order: 'x.name',
  schema: {
    name: { type: 'string', required: true, max: 128 },
    vehicle_reg: { type: 'string', max: 32 },
    vehicle_capacity: { type: 'int', min: 1, max: 200 },
    driver_name: { type: 'string', max: 255 },
    driver_phone: { type: 'phone' },
    stops: { type: 'text', max: 2000 },
    term_fee: { type: 'number', min: 0 },
  },
});

crud({
  path: 'dormitories',
  table: 'dormitories',
  prefix: 'dorm',
  entity: 'boarding',
  read: ROLES.staff,
  write: ROLES.leadership,
  writeCaps: ['boarding'],
  list: `SELECT x.*, (SELECT COUNT(*) FROM students s WHERE s.dormitory_id = x.id AND s.status = 'active') AS occupants
         FROM dormitories x`,
  order: 'x.name',
  schema: {
    name: { type: 'string', required: true, max: 128 },
    gender: { type: 'enum', values: ['male', 'female', 'mixed'] },
    capacity: { type: 'int', required: true, min: 1, max: 2000 },
    patron: { type: 'string', max: 255 },
  },
});

/* ================================================================== */
/* Library                                                              */
/* ================================================================== */

crud({
  path: 'library/books',
  table: 'library_books',
  prefix: 'book',
  entity: 'library',
  read: ROLES.everyone,
  write: ROLES.library,
  list: `SELECT x.*, x.copies_total - (SELECT COUNT(*) FROM library_loans l WHERE l.book_id = x.id AND l.returned_on IS NULL) AS available
         FROM library_books x`,
  order: 'x.title',
  filters: ['category'],
  schema: {
    isbn: { type: 'string', max: 32, label: 'ISBN' },
    title: { type: 'string', required: true, max: 255 },
    author: { type: 'string', max: 255 },
    category: { type: 'string', max: 128 },
    publisher: { type: 'string', max: 255 },
    shelf: { type: 'string', max: 64 },
    copies_total: { type: 'int', required: true, min: 0, max: 10000, label: 'number of copies' },
  },
});

operationsRouter.get(
  '/library/loans',
  allow(ROLES.library),
  handle(async (req) => {
    const settings = await getSettings();
    const open = req.query.status !== 'all';
    const { rows } = await database.query<any>(
      `SELECT l.*, b.title, b.author,
              COALESCE(s.first_name || ' ' || s.last_name, t.first_name || ' ' || t.last_name) AS borrower,
              CASE WHEN l.student_id IS NOT NULL THEN 'student' ELSE 'staff' END AS borrower_type,
              c.title AS class_name
       FROM library_loans l JOIN library_books b ON b.id = l.book_id
       LEFT JOIN students s ON s.id = l.student_id LEFT JOIN classes c ON c.id = s.class_id
       LEFT JOIN teachers t ON t.id = l.staff_id
       ${open ? 'WHERE l.returned_on IS NULL' : ''}
       ORDER BY l.due_on LIMIT 1000;`
    );
    const today = new Date();
    return {
      loans: rows.map((loan) => {
        const overdueDays = loan.returned_on ? 0 : Math.max(0, Math.floor((today.getTime() - new Date(loan.due_on).getTime()) / 86_400_000));
        return { ...loan, overdue_days: overdueDays, accrued_fine: money(overdueDays * Number(settings.library_daily_fine || 0)) };
      }),
    };
  })
);

operationsRouter.post(
  '/library/loans',
  allow(ROLES.library),
  handle(async (req, res) => {
    const values = validate(req.body, {
      book_id: { type: 'id', required: true, label: 'book' },
      student_id: { type: 'id' },
      staff_id: { type: 'id' },
      due_on: { type: 'date' },
    });
    if (!values.student_id === !values.staff_id) throw badRequest('Choose either a student or a staff member as the borrower.');
    const settings = await getSettings();
    const book = await database.query<any>(
      `SELECT b.title, b.copies_total - (SELECT COUNT(*) FROM library_loans l WHERE l.book_id = b.id AND l.returned_on IS NULL) AS available
       FROM library_books b WHERE b.id = $1;`,
      [values.book_id]
    );
    if (!book.rows[0]) throw notFound('Book');
    if (Number(book.rows[0].available) <= 0) throw conflict('All copies of this book are on loan.');
    const due = values.due_on || new Date(Date.now() + Number(settings.library_loan_days || 14) * 86_400_000).toISOString().slice(0, 10);
    const id = newId('loan');
    await database.query(
      `INSERT INTO library_loans (id, book_id, student_id, staff_id, due_on, issued_by) VALUES ($1, $2, $3, $4, $5, $6);`,
      [id, values.book_id, values.student_id, values.staff_id, due, req.user.name]
    );
    await audit(req.user, 'BOOK_ISSUED', 'library', id, { book: book.rows[0].title });
    res.status(201);
    return { id, due_on: due };
  })
);

operationsRouter.post(
  '/library/loans/:id/return',
  allow(ROLES.library),
  handle(async (req) => {
    const settings = await getSettings();
    const { rows } = await database.query<any>('SELECT * FROM library_loans WHERE id = $1 AND returned_on IS NULL;', [req.params.id]);
    const loan = rows[0];
    if (!loan) throw notFound('Open loan');
    const overdueDays = Math.max(0, Math.floor((Date.now() - new Date(loan.due_on).getTime()) / 86_400_000));
    const fine = req.body?.waive_fine === true ? 0 : money(overdueDays * Number(settings.library_daily_fine || 0));
    await database.query(`UPDATE library_loans SET returned_on = CURRENT_DATE, fine_amount = $1 WHERE id = $2;`, [fine, loan.id]);
    await audit(req.user, 'BOOK_RETURNED', 'library', loan.id, { fine });
    return { fine };
  })
);

/* ================================================================== */
/* Audit log                                                            */
/* ================================================================== */

operationsRouter.get(
  '/audit-logs',
  allow(['admin', 'super_admin', 'principal', 'board']),
  handle(async (req) => {
    const { limit, offset } = paging(req, 100);
    const params: any[] = [];
    const where: string[] = [];
    if (str(req.query.entity)) {
      params.push(req.query.entity);
      where.push(`entity = $${params.length}`);
    }
    if (str(req.query.search)) {
      params.push(`%${String(req.query.search).toLowerCase()}%`);
      where.push(`(LOWER(actor) LIKE $${params.length} OR LOWER(action) LIKE $${params.length})`);
    }
    const { rows } = await database.query(
      `SELECT * FROM audit_logs ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
       ORDER BY created_at DESC LIMIT ${limit} OFFSET ${offset};`,
      params
    );
    return {
      logs: rows.map((r: any) => {
        let details = r.details;
        try {
          details = JSON.parse(r.details);
        } catch {
          /* keep raw */
        }
        return { ...r, details };
      }),
    };
  })
);

/* ================================================================== */
/* Portal: a child's overview for parents                               */
/* ================================================================== */

operationsRouter.get(
  '/portal/children',
  allow(['parent', 'student']),
  handle(async (req) => {
    const ids = await linkedStudentIds(req.user);
    if (!ids.length) return { children: [] };
    const { rows } = await database.query(
      `SELECT s.id, s.first_name, s.last_name, s.student_id, s.class_id, c.title AS class_name, s.avatar_url, (${BALANCE_SQL}) AS balance
       FROM students s LEFT JOIN classes c ON c.id = s.class_id WHERE s.id = ANY($1) ORDER BY s.first_name;`,
      [ids]
    );
    return { children: rows };
  })
);

operationsRouter.get(
  '/portal/children/:id/discipline',
  allow(['parent']),
  handle(async (req) => {
    await assertStudentAccess(req.user, String(req.params.id));
    const { rows } = await database.query(
      `SELECT incident_date, category, severity, description, action_taken FROM discipline_records
       WHERE student_id = $1 AND parent_notified = TRUE ORDER BY incident_date DESC;`,
      [req.params.id]
    );
    return { records: rows };
  })
);
