import { Router } from 'express';
import { database, Queryable } from '../database.js';
import { assertStudentAccess, createUserAccount, linkedStudentIds, syncDirectory } from '../auth.js';
import { syncDepartments } from '../schema.js';
import { InviteResult, publicBaseUrl, sendInvitation, sendPasswordReset } from '../invitations.js';
import { Delivery, emailHtml, normalizePhone, notify } from '../notify.js';
import {
  AuthedRequest,
  POSITIONS,
  ROLES,
  Schema,
  allow,
  allowOr,
  audit,
  badRequest,
  conflict,
  forbidden,
  getSettings,
  handle,
  hasRole,
  insertSql,
  newId,
  nextNumber,
  notFound,
  paging,
  str,
  updateSet,
  validate,
} from '../lib.js';

export const peopleRouter = Router();

export const BALANCE_SQL = `
  COALESCE((SELECT SUM(i.total) FROM invoices i WHERE i.student_id = s.id AND i.status = 'issued'), 0)
  - COALESCE((SELECT SUM(p.amount) FROM fee_payments p WHERE p.student_id = s.id AND p.status = 'completed'), 0)`;

/* ================================================================== */
/* Students                                                             */
/* ================================================================== */

const studentSchema: Schema = {
  student_id: { type: 'string', max: 64, label: 'admission number' },
  first_name: { type: 'string', required: true, max: 128, label: 'first name' },
  middle_name: { type: 'string', max: 128 },
  last_name: { type: 'string', required: true, max: 128, label: 'last name' },
  class_id: { type: 'id', label: 'class' },
  date_of_birth: { type: 'date', label: 'date of birth' },
  gender: { type: 'enum', values: ['male', 'female', 'other'] },
  status: { type: 'enum', values: ['active', 'suspended', 'transferred', 'graduated', 'withdrawn'] },
  admission_date: { type: 'date', label: 'admission date' },
  email: { type: 'email' },
  upi_number: { type: 'string', max: 64, label: 'UPI / NEMIS number' },
  birth_certificate_no: { type: 'string', max: 64 },
  nationality: { type: 'string', max: 64 },
  religion: { type: 'string', max: 64 },
  address: { type: 'text', max: 500 },
  previous_school: { type: 'string', max: 255 },
  blood_group: { type: 'enum', values: ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'] },
  allergies: { type: 'text', max: 1000 },
  medical_notes: { type: 'text', max: 2000 },
  boarding_status: { type: 'enum', values: ['day', 'boarder'] },
  dormitory_id: { type: 'id' },
  transport_route_id: { type: 'id' },
  transport_stop: { type: 'string', max: 128 },
  avatar_url: { type: 'string', max: 1000 },
};

const guardianSchema: Schema = {
  first_name: { type: 'string', required: true, max: 128, label: 'guardian first name' },
  last_name: { type: 'string', required: true, max: 128, label: 'guardian last name' },
  phone: { type: 'phone', required: true, label: 'guardian phone' },
  email: { type: 'email' },
  national_id: { type: 'string', max: 64 },
  occupation: { type: 'string', max: 128 },
  address: { type: 'text', max: 500 },
};

async function syncLegacyStudentColumns(db: Queryable, studentId: string) {
  // Keep `grade`, `section` and primary-guardian columns populated for older reports.
  await db.query(
    `UPDATE students s SET
       grade = COALESCE(c.grade, s.grade),
       section = COALESCE(c.stream, c.title, s.section),
       updated_at = CURRENT_TIMESTAMP
     FROM classes c WHERE s.id = $1 AND c.id = s.class_id;`,
    [studentId]
  );
  await db.query(
    `UPDATE students s SET guardian_name = g.first_name || ' ' || g.last_name, guardian_phone = g.phone
     FROM student_guardians sg JOIN guardians g ON g.id = sg.guardian_id
     WHERE s.id = $1 AND sg.student_id = s.id AND sg.is_primary = TRUE;`,
    [studentId]
  );
}

async function createStudent(db: Queryable, values: Record<string, any>, actor: AuthedRequest['user']) {
  const settings = await getSettings(db);
  if (values.class_id) {
    const cls = await db.query('SELECT id FROM classes WHERE id = $1;', [values.class_id]);
    if (!cls.rows.length) throw badRequest('The selected class does not exist.');
  }
  const record = {
    ...values,
    id: newId('stu'),
    student_id: values.student_id || (await nextNumber('admission', settings.admission_prefix || 'ADM', db)),
    status: values.status || 'active',
    admission_date: values.admission_date || new Date().toISOString().slice(0, 10),
  };
  const insert = insertSql('students', record);
  const { rows } = await db.query(insert.sql, insert.params);
  await syncLegacyStudentColumns(db, record.id);
  await audit(actor, 'STUDENT_CREATED', 'students', record.id, { admission_no: record.student_id });
  return rows[0];
}

async function linkGuardian(
  db: Queryable,
  studentId: string,
  guardian: { id?: string; values?: Record<string, any> },
  relationship: string,
  isPrimary: boolean
) {
  let guardianId = guardian.id;
  if (!guardianId && guardian.values) {
    // Reuse an existing guardian with the same phone number (siblings share parents). Numbers are
    // compared on their last 9 digits so "0711 987 654" and "+254711987654" match.
    const phone = normalizePhone(guardian.values.phone) || guardian.values.phone;
    const digits = String(phone).replace(/\D/g, '').slice(-9);
    const existing = await db.query<{ id: string }>(
      `SELECT id FROM guardians WHERE RIGHT(regexp_replace(phone, '[^0-9]', '', 'g'), 9) = $1 ORDER BY (user_id IS NOT NULL) DESC LIMIT 1;`,
      [digits]
    );
    guardianId = existing.rows[0]?.id;
    if (!guardianId) {
      guardianId = newId('gdn');
      const insert = insertSql('guardians', { id: guardianId, ...guardian.values, phone });
      await db.query(insert.sql, insert.params);
    }
  }
  if (!guardianId) throw badRequest('Guardian details are required.');
  if (isPrimary) await db.query('UPDATE student_guardians SET is_primary = FALSE WHERE student_id = $1;', [studentId]);
  await db.query(
    `INSERT INTO student_guardians (student_id, guardian_id, relationship, is_primary)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (student_id, guardian_id) DO UPDATE SET relationship = EXCLUDED.relationship, is_primary = EXCLUDED.is_primary;`,
    [studentId, guardianId, relationship || 'Parent', isPrimary]
  );
  await syncLegacyStudentColumns(db, studentId);
  return guardianId;
}

peopleRouter.get(
  '/students',
  handle(async (req) => {
    const { limit, offset } = paging(req, 100);
    const where: string[] = [];
    const params: any[] = [];
    const add = (sql: string, value: any) => {
      params.push(value);
      where.push(sql.replace('?', `$${params.length}`));
    };

    if (!hasRole(req.user, ROLES.staff)) {
      const ids = await linkedStudentIds(req.user);
      if (!ids.length) return { students: [], total: 0 };
      add('s.id = ANY(?)', ids);
    }
    const search = str(req.query.search);
    if (search) {
      params.push(`%${search.toLowerCase()}%`);
      const i = params.length;
      where.push(`(LOWER(s.first_name || ' ' || s.last_name) LIKE $${i} OR LOWER(s.student_id) LIKE $${i} OR LOWER(COALESCE(s.upi_number,'')) LIKE $${i})`);
    }
    if (str(req.query.class_id)) add('s.class_id = ?', req.query.class_id);
    if (str(req.query.grade)) add('c.grade = ?', req.query.grade);
    if (str(req.query.gender)) add('s.gender = ?', req.query.gender);
    if (str(req.query.boarding_status)) add('s.boarding_status = ?', req.query.boarding_status);
    const status = str(req.query.status) ?? 'active';
    if (status !== 'all') add('s.status = ?', status);

    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const total = await database.query<{ n: string }>(
      `SELECT COUNT(*) AS n FROM students s LEFT JOIN classes c ON c.id = s.class_id ${whereSql};`,
      params
    );
    const includeBalance = hasRole(req.user, ROLES.finance) || hasRole(req.user, ROLES.leadership) || !hasRole(req.user, ROLES.staff);
    const { rows } = await database.query(
      `SELECT s.id, s.student_id, s.first_name, s.middle_name, s.last_name, s.gender, s.date_of_birth, s.status,
              s.class_id, c.title AS class_name, c.grade, s.boarding_status, s.admission_date, s.avatar_url,
              s.guardian_name, s.guardian_phone, s.upi_number
              ${includeBalance ? `, (${BALANCE_SQL}) AS balance` : ''}
       FROM students s LEFT JOIN classes c ON c.id = s.class_id
       ${whereSql}
       ORDER BY c.grade NULLS LAST, c.title NULLS LAST, s.last_name, s.first_name
       LIMIT ${limit} OFFSET ${offset};`,
      params
    );
    return { students: rows, total: Number(total.rows[0].n) };
  })
);

peopleRouter.get(
  '/students/:id',
  handle(async (req) => {
    const id = String(req.params.id);
    await assertStudentAccess(req.user, id);
    const { rows } = await database.query<any>(
      `SELECT s.*, c.title AS class_name, c.grade AS class_grade, (${BALANCE_SQL}) AS balance,
              d.name AS dormitory_name, r.name AS transport_route_name,
              ct.first_name || ' ' || ct.last_name AS class_teacher_name
       FROM students s
       LEFT JOIN classes c ON c.id = s.class_id
       LEFT JOIN teachers ct ON ct.id = c.class_teacher_id
       LEFT JOIN dormitories d ON d.id = s.dormitory_id
       LEFT JOIN transport_routes r ON r.id = s.transport_route_id
       WHERE s.id = $1;`,
      [id]
    );
    if (!rows[0]) throw notFound('Student');
    const guardians = await database.query(
      `SELECT g.*, sg.relationship, sg.is_primary, sg.can_pickup, (g.user_id IS NOT NULL) AS has_login,
              (SELECT u.status FROM users u WHERE u.id = g.user_id) AS login_status
       FROM student_guardians sg JOIN guardians g ON g.id = sg.guardian_id
       WHERE sg.student_id = $1 ORDER BY sg.is_primary DESC, g.first_name;`,
      [id]
    );
    const attendance = await database.query(
      `SELECT COUNT(*) AS total,
              COUNT(*) FILTER (WHERE status = 'present') AS present,
              COUNT(*) FILTER (WHERE status = 'absent') AS absent,
              COUNT(*) FILTER (WHERE status = 'late') AS late,
              COUNT(*) FILTER (WHERE status = 'excused') AS excused
       FROM attendance WHERE student_id = $1;`,
      [id]
    );
    const results = await database.query(
      `SELECT r.id, r.percentage, r.grade_letter, r.cbc_rating, r.teacher_comment, r.term_id,
              a.title AS assessment_title, a.assessment_type, sub.name AS subject_name, r.updated_at
       FROM results r JOIN assessments a ON a.id = r.assessment_id JOIN subjects sub ON sub.id = r.subject_id
       WHERE r.student_id = $1 ORDER BY r.updated_at DESC LIMIT 20;`,
      [id]
    );
    const staffView = hasRole(req.user, ROLES.staff);
    const discipline = staffView
      ? await database.query(`SELECT * FROM discipline_records WHERE student_id = $1 ORDER BY incident_date DESC LIMIT 20;`, [id])
      : { rows: [] };
    const clinic = hasRole(req.user, ROLES.welfare) || !staffView
      ? await database.query(`SELECT * FROM clinic_visits WHERE student_id = $1 ORDER BY visit_date DESC LIMIT 20;`, [id])
      : { rows: [] };
    const loans = await database.query(
      `SELECT l.*, b.title FROM library_loans l JOIN library_books b ON b.id = l.book_id
       WHERE l.student_id = $1 AND l.returned_on IS NULL;`,
      [id]
    );
    return {
      student: rows[0],
      guardians: guardians.rows,
      attendance: attendance.rows[0],
      results: results.rows,
      discipline: discipline.rows,
      clinic: clinic.rows,
      library_loans: loans.rows,
    };
  })
);

/* ------------------------------------------------------------------ */
/* Parent portal invitations                                            */
/* ------------------------------------------------------------------ */

export type GuardianNotice =
  | (InviteResult & { kind: 'invited' })
  | { kind: 'notified'; name: string; delivery: Delivery }
  | { kind: 'skipped'; name: string; reason: string };

/**
 * Gives a guardian parent-portal access: creates a pending parent login (email and/or phone)
 * and sends the invitation link, or re-sends it if one is already pending.
 */
export async function inviteGuardian(req: AuthedRequest, guardianId: string): Promise<GuardianNotice> {
  const { rows } = await database.query<any>('SELECT * FROM guardians WHERE id = $1;', [guardianId]);
  const guardian = rows[0];
  if (!guardian) throw notFound('Guardian');
  const name = `${guardian.first_name} ${guardian.last_name}`;
  const kids = await database.query<{ first_name: string }>(
    `SELECT s.first_name FROM student_guardians sg JOIN students s ON s.id = sg.student_id
     WHERE sg.guardian_id = $1 AND s.status = 'active' ORDER BY s.first_name;`,
    [guardianId]
  );
  const childNames = kids.rows.map((k) => k.first_name);

  if (guardian.user_id) {
    const user = (await database.query<any>('SELECT status FROM users WHERE id = $1;', [guardian.user_id])).rows[0];
    if (user?.status === 'pending') return { kind: 'invited', ...(await sendInvitation(req, req.user, guardian.user_id, { childNames })) };
    return { kind: 'skipped', name, reason: 'already has portal access' };
  }
  if (!guardian.email && !normalizePhone(guardian.phone)) return { kind: 'skipped', name, reason: 'no phone number or email on record' };

  const userId = newId('usr');
  await database.transaction(async (tx) => {
    // An email already used by another login is left off; the phone number still works.
    const emailTaken = guardian.email
      ? (await tx.query('SELECT 1 FROM users WHERE LOWER(email) = LOWER($1);', [guardian.email])).rows.length > 0
      : false;
    await createUserAccount(tx, {
      id: userId,
      schoolId: req.user.school_id,
      email: emailTaken ? null : guardian.email,
      phone: guardian.phone,
      firstName: guardian.first_name,
      lastName: guardian.last_name,
      role: 'parent',
      invitedBy: req.user.name,
    });
    await tx.query('UPDATE guardians SET user_id = $1 WHERE id = $2;', [userId, guardian.id]);
  });
  return { kind: 'invited', ...(await sendInvitation(req, req.user, userId, { childNames })) };
}

/**
 * After a learner is enrolled: invite guardians who have no portal access yet, and tell parents
 * who already use the portal that the new child has been added to their account.
 */
export async function notifyGuardiansOfEnrolment(req: AuthedRequest, studentId: string): Promise<GuardianNotice[]> {
  const student = (await database.query<any>('SELECT first_name, last_name FROM students WHERE id = $1;', [studentId])).rows[0];
  const guardians = await database.query<any>(
    `SELECT g.id, g.first_name, g.last_name, g.email, g.phone, u.status AS login_status
     FROM student_guardians sg JOIN guardians g ON g.id = sg.guardian_id LEFT JOIN users u ON u.id = g.user_id
     WHERE sg.student_id = $1 ORDER BY sg.is_primary DESC;`,
    [studentId]
  );
  const settings = await getSettings();
  const school = settings.school_name || req.user.school_name || 'the school';
  const results: GuardianNotice[] = [];
  for (const g of guardians.rows) {
    try {
      if (g.login_status === 'active') {
        const link = `${publicBaseUrl(req)}/login`;
        const lines = [`Hi ${g.first_name},`, `${student.first_name} ${student.last_name} has been enrolled at ${school} and added to your parent portal.`];
        const delivery = await notify({
          name: `${g.first_name} ${g.last_name}`,
          email: g.email,
          phone: g.phone,
          subject: `${student.first_name} has been added to your parent portal`,
          text: `${lines.join('\n\n')}\n\n${link}`,
          html: emailHtml({ heading: `${student.first_name} is enrolled`, paragraphs: lines, buttonLabel: 'Open the parent portal', buttonUrl: link, footer: `Sent by ${school}.` }),
          sms: `${school}: ${student.first_name} ${student.last_name} has been added to your parent portal. ${link}`,
          actor: req.user.name,
        });
        results.push({ kind: 'notified', name: `${g.first_name} ${g.last_name}`, delivery });
      } else {
        results.push(await inviteGuardian(req, g.id));
      }
    } catch (error: any) {
      results.push({ kind: 'skipped', name: `${g.first_name} ${g.last_name}`, reason: error.message || 'could not be invited' });
    }
  }
  return results;
}

peopleRouter.post(
  '/students',
  allow(ROLES.leadership),
  handle(async (req, res) => {
    const values = validate(req.body, studentSchema);
    const guardianInput = req.body?.guardian;
    const guardian = guardianInput ? validate(guardianInput, guardianSchema) : null;
    const student = await database.transaction(async (tx) => {
      const created = await createStudent(tx, values, req.user);
      if (guardian) {
        await linkGuardian(tx, created.id, { values: guardian }, str(guardianInput.relationship) || 'Parent', true);
      }
      return created;
    });
    // Parents are invited to the portal by default when a learner is enrolled.
    const guardians = req.body?.notify_guardians === false ? [] : await notifyGuardiansOfEnrolment(req, student.id);
    res.status(201);
    return { student, guardians };
  })
);

peopleRouter.post(
  '/students/import',
  allow(ROLES.leadership),
  handle(async (req) => {
    const rows = req.body?.rows;
    if (!Array.isArray(rows) || !rows.length) throw badRequest('Add at least one student row to import.');
    if (rows.length > 1000) throw badRequest('Import up to 1,000 students at a time.');

    const classes = await database.query<{ id: string; title: string; code: string }>('SELECT id, title, code FROM classes;');
    const classByName = new Map<string, string>();
    for (const c of classes.rows) {
      classByName.set(c.title.toLowerCase(), c.id);
      classByName.set(c.code.toLowerCase(), c.id);
    }

    const errors: Array<{ row: number; error: string }> = [];
    let created = 0;
    let invited = 0;
    for (const [index, raw] of rows.entries()) {
      try {
        const className = str(raw.class)?.toLowerCase();
        const classId = className ? classByName.get(className) : undefined;
        if (className && !classId) throw badRequest(`Class "${raw.class}" was not found.`);
        const values = validate({ ...raw, class_id: classId }, studentSchema);
        const guardian = raw.guardian_phone
          ? validate(
              {
                first_name: str(raw.guardian_first_name) || str(raw.guardian_name)?.split(' ')[0],
                last_name: str(raw.guardian_last_name) || str(raw.guardian_name)?.split(' ').slice(1).join(' ') || '-',
                phone: raw.guardian_phone,
                email: raw.guardian_email,
              },
              guardianSchema
            )
          : null;
        const studentId = await database.transaction(async (tx) => {
          const student = await createStudent(tx, values, req.user);
          if (guardian) await linkGuardian(tx, student.id, { values: guardian }, str(raw.guardian_relationship) || 'Parent', true);
          return student.id as string;
        });
        created += 1;
        if (req.body?.notify_guardians === true && guardian) {
          const notices = await notifyGuardiansOfEnrolment(req, studentId);
          invited += notices.filter((n) => n.kind === 'invited').length;
        }
      } catch (error: any) {
        errors.push({ row: index + 1, error: error.message || 'Invalid row' });
      }
    }
    await audit(req.user, 'STUDENTS_IMPORTED', 'students', null, { created, failed: errors.length, invited });
    return { created, errors, invited };
  })
);

peopleRouter.patch(
  '/students/:id',
  allowOr(ROLES.leadership, ['boarding']),
  handle(async (req) => {
    const values = validate(req.body, studentSchema, true);
    // The boarding master may only change boarding arrangements.
    if (!hasRole(req.user, ROLES.leadership)) {
      const extra = Object.keys(values).filter((k) => !['boarding_status', 'dormitory_id'].includes(k));
      if (extra.length) throw forbidden('You can only change a learner’s boarding status and dormitory.');
    }
    if (values.first_name === null || values.last_name === null) throw badRequest('Student names cannot be empty.');
    if (values.student_id === null) delete values.student_id;
    const set = updateSet(values);
    if (set.empty) return { success: true };
    const { rows } = await database.query(
      `UPDATE students SET ${set.sql}, updated_at = CURRENT_TIMESTAMP WHERE id = $${set.params.length + 1} RETURNING *;`,
      [...set.params, req.params.id]
    );
    if (!rows[0]) throw notFound('Student');
    await syncLegacyStudentColumns(database, String(req.params.id));
    await audit(req.user, 'STUDENT_UPDATED', 'students', String(req.params.id), { fields: Object.keys(values) });
    return { student: rows[0] };
  })
);

peopleRouter.delete(
  '/students/:id',
  allow(['admin', 'super_admin', 'principal']),
  handle(async (req) => {
    const id = String(req.params.id);
    const money = await database.query(
      `SELECT (SELECT COUNT(*) FROM invoices WHERE student_id = $1) + (SELECT COUNT(*) FROM fee_payments WHERE student_id = $1) AS n;`,
      [id]
    );
    if (Number(money.rows[0].n) > 0) {
      throw conflict('This student has financial records. Change their status to withdrawn or transferred instead of deleting.');
    }
    const { rows } = await database.query('DELETE FROM students WHERE id = $1 RETURNING student_id;', [id]);
    if (!rows[0]) throw notFound('Student');
    await audit(req.user, 'STUDENT_DELETED', 'students', id, { admission_no: rows[0].student_id });
    return { success: true };
  })
);

peopleRouter.post(
  '/students/promote',
  allow(ROLES.leadership),
  handle(async (req) => {
    const fromClass = str(req.body?.from_class_id);
    const toClass = str(req.body?.to_class_id);
    const graduate = req.body?.graduate === true;
    const ids: string[] | undefined = Array.isArray(req.body?.student_ids) ? req.body.student_ids : undefined;
    if (!fromClass) throw badRequest('Choose the class to promote from.');
    if (!graduate && !toClass) throw badRequest('Choose the class to promote to, or mark the students as graduated.');
    const params: any[] = [fromClass];
    let filter = `class_id = $1 AND status = 'active'`;
    if (ids?.length) {
      params.push(ids);
      filter += ` AND id = ANY($2)`;
    }
    const result = graduate
      ? await database.query(`UPDATE students SET status = 'graduated', updated_at = CURRENT_TIMESTAMP WHERE ${filter} RETURNING id;`, params)
      : await database.query(
          `UPDATE students SET class_id = $${params.length + 1}, updated_at = CURRENT_TIMESTAMP WHERE ${filter} RETURNING id;`,
          [...params, toClass]
        );
    for (const row of result.rows as Array<{ id: string }>) await syncLegacyStudentColumns(database, row.id);
    await audit(req.user, graduate ? 'STUDENTS_GRADUATED' : 'STUDENTS_PROMOTED', 'students', null, {
      from: fromClass,
      to: toClass,
      count: result.rows.length,
    });
    return { moved: result.rows.length };
  })
);

peopleRouter.post(
  '/students/:id/guardians',
  allow(ROLES.leadership),
  handle(async (req) => {
    const studentId = String(req.params.id);
    const exists = await database.query('SELECT 1 FROM students WHERE id = $1;', [studentId]);
    if (!exists.rows.length) throw notFound('Student');
    const guardianId = str(req.body?.guardian_id);
    const values = guardianId ? undefined : validate(req.body, guardianSchema);
    const id = await linkGuardian(
      database,
      studentId,
      { id: guardianId, values },
      str(req.body?.relationship) || 'Parent',
      req.body?.is_primary === true
    );
    await audit(req.user, 'GUARDIAN_LINKED', 'students', studentId, { guardian_id: id });
    return { guardian_id: id };
  })
);

peopleRouter.delete(
  '/students/:id/guardians/:guardianId',
  allow(ROLES.leadership),
  handle(async (req) => {
    await database.query('DELETE FROM student_guardians WHERE student_id = $1 AND guardian_id = $2;', [
      req.params.id,
      req.params.guardianId,
    ]);
    await audit(req.user, 'GUARDIAN_UNLINKED', 'students', String(req.params.id), { guardian_id: req.params.guardianId });
    return { success: true };
  })
);

/* ================================================================== */
/* Guardians                                                            */
/* ================================================================== */

peopleRouter.get(
  '/guardians',
  allow(ROLES.staff),
  handle(async (req) => {
    const search = str(req.query.search);
    const params: any[] = [];
    let where = '';
    if (search) {
      params.push(`%${search.toLowerCase()}%`);
      where = `WHERE LOWER(g.first_name || ' ' || g.last_name) LIKE $1 OR g.phone LIKE $1 OR LOWER(COALESCE(g.email,'')) LIKE $1`;
    }
    const { rows } = await database.query(
      `SELECT g.*, (g.user_id IS NOT NULL) AS has_login,
              (SELECT u.status FROM users u WHERE u.id = g.user_id) AS login_status,
              COALESCE(json_agg(json_build_object('id', s.id, 'name', s.first_name || ' ' || s.last_name,
                'relationship', sg.relationship, 'class_name', c.title)) FILTER (WHERE s.id IS NOT NULL), '[]') AS children
       FROM guardians g
       LEFT JOIN student_guardians sg ON sg.guardian_id = g.id
       LEFT JOIN students s ON s.id = sg.student_id
       LEFT JOIN classes c ON c.id = s.class_id
       ${where}
       GROUP BY g.id ORDER BY g.first_name, g.last_name LIMIT 500;`,
      params
    );
    return { guardians: rows };
  })
);

peopleRouter.patch(
  '/guardians/:id',
  allow(ROLES.leadership),
  handle(async (req) => {
    const values = validate(req.body, guardianSchema, true);
    const set = updateSet(values);
    if (set.empty) return { success: true };
    const { rows } = await database.query(`UPDATE guardians SET ${set.sql} WHERE id = $${set.params.length + 1} RETURNING *;`, [
      ...set.params,
      req.params.id,
    ]);
    if (!rows[0]) throw notFound('Guardian');
    return { guardian: rows[0] };
  })
);

/** Invites (or re-invites) a guardian to the parent portal. Optionally saves a new email first. */
peopleRouter.post(
  '/guardians/:id/invite',
  allow(ROLES.leadership),
  handle(async (req) => {
    const { rows } = await database.query<any>('SELECT * FROM guardians WHERE id = $1;', [req.params.id]);
    const guardian = rows[0];
    if (!guardian) throw notFound('Guardian');
    const extra = validate(req.body || {}, { email: { type: 'email' } }, true);
    if (extra.email && !guardian.user_id) {
      await database.query('UPDATE guardians SET email = $1 WHERE id = $2;', [extra.email, guardian.id]);
    }
    const result = await inviteGuardian(req, guardian.id);
    if (result.kind === 'skipped') throw conflict(`${result.name} ${result.reason}.`);
    return result;
  })
);

/** Invites every guardian of an active learner who doesn't use the parent portal yet. */
peopleRouter.post(
  '/guardians/invite-all',
  allow(ROLES.leadership),
  handle(async (req) => {
    const { rows } = await database.query<{ id: string }>(
      `SELECT DISTINCT g.id FROM guardians g
       JOIN student_guardians sg ON sg.guardian_id = g.id JOIN students s ON s.id = sg.student_id
       LEFT JOIN users u ON u.id = g.user_id
       WHERE s.status = 'active' AND (g.user_id IS NULL OR u.status = 'pending')
       LIMIT 1000;`
    );
    const invited: GuardianNotice[] = [];
    const skipped: Array<{ name: string; reason: string }> = [];
    for (const row of rows) {
      try {
        const result = await inviteGuardian(req, row.id);
        if (result.kind === 'skipped') skipped.push({ name: result.name, reason: result.reason });
        else invited.push(result);
      } catch (error: any) {
        skipped.push({ name: row.id, reason: error.message });
      }
    }
    await audit(req.user, 'PARENTS_INVITED', 'guardians', null, { invited: invited.length, skipped: skipped.length });
    return {
      invited: invited.length,
      skipped,
      links: invited.map((r: any) => ({ name: r.name, phone: r.phone, email: r.email, link: r.link, share_text: r.share_text, delivery: r.delivery })),
    };
  })
);

/* ================================================================== */
/* Staff                                                                */
/* ================================================================== */

const staffSchema: Schema = {
  staff_id: { type: 'string', max: 64, label: 'staff number' },
  first_name: { type: 'string', required: true, max: 128, label: 'first name' },
  last_name: { type: 'string', required: true, max: 128, label: 'last name' },
  email: { type: 'email' },
  phone: { type: 'phone' },
  gender: { type: 'enum', values: ['male', 'female', 'other'] },
  staff_type: { type: 'enum', values: ['teaching', 'non_teaching'] },
  job_title: { type: 'string', max: 128, label: 'job title' },
  department: { type: 'string', max: 128 },
  specialization: { type: 'string', max: 255 },
  employment_type: { type: 'enum', values: ['permanent', 'contract', 'part_time', 'intern', 'volunteer', 'bom'] },
  date_joined: { type: 'date' },
  national_id: { type: 'string', max: 64 },
  tsc_number: { type: 'string', max: 64, label: 'TSC number' },
  qualifications: { type: 'text', max: 2000 },
  basic_salary: { type: 'number', min: 0 },
  status: { type: 'enum', values: ['active', 'on_leave', 'suspended', 'exited'] },
  emergency_contact: { type: 'string', max: 255 },
};

const LOGIN_ROLES = ['admin', 'principal', 'deputy_principal', 'teacher', 'accountant', 'librarian', 'nurse', 'staff', 'board'] as const;

peopleRouter.get(
  '/staff',
  allow(ROLES.staff),
  handle(async (req) => {
    const params: any[] = [];
    const where: string[] = [];
    const search = str(req.query.search);
    if (search) {
      params.push(`%${search.toLowerCase()}%`);
      where.push(`(LOWER(t.first_name || ' ' || t.last_name) LIKE $${params.length} OR LOWER(t.staff_id) LIKE $${params.length})`);
    }
    if (str(req.query.staff_type)) {
      params.push(req.query.staff_type);
      where.push(`t.staff_type = $${params.length}`);
    }
    const status = str(req.query.status) ?? 'active';
    if (status !== 'all') {
      params.push(status);
      where.push(`t.status = $${params.length}`);
    }
    const showPay = hasRole(req.user, ROLES.finance);
    const { rows } = await database.query(
      `SELECT t.id, t.staff_id, t.first_name, t.last_name, t.email, t.phone, t.gender, t.staff_type, t.job_title,
              t.department, t.specialization, t.employment_type, t.date_joined, t.status, t.tsc_number,
              ${showPay ? 't.basic_salary,' : ''}
              u.role AS login_role, u.status AS login_status, u.last_login_at,
              (SELECT COUNT(*) FROM teacher_assignments ta WHERE ta.teacher_id = t.id AND ta.is_active) AS assignment_count,
              (SELECT string_agg(c.title, ', ') FROM classes c WHERE c.class_teacher_id = t.id) AS class_teacher_of
       FROM teachers t LEFT JOIN users u ON u.id = t.user_id
       ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
       ORDER BY t.first_name, t.last_name;`,
      params
    );
    return { staff: rows };
  })
);

peopleRouter.get(
  '/staff/:id',
  allow(ROLES.staff),
  handle(async (req) => {
    const { rows } = await database.query<any>(
      `SELECT t.*, u.role AS login_role, u.status AS login_status, u.last_login_at
       FROM teachers t LEFT JOIN users u ON u.id = t.user_id WHERE t.id = $1;`,
      [req.params.id]
    );
    if (!rows[0]) throw notFound('Staff member');
    if (!hasRole(req.user, ROLES.finance)) delete rows[0].basic_salary;
    const assignments = await database.query(
      `SELECT ta.id, ta.class_id, ta.subject_id, c.title AS class_name, s.name AS subject_name
       FROM teacher_assignments ta JOIN classes c ON c.id = ta.class_id JOIN subjects s ON s.id = ta.subject_id
       WHERE ta.teacher_id = $1 AND ta.is_active ORDER BY c.title, s.name;`,
      [req.params.id]
    );
    const positions = await database.query<{ position: string }>('SELECT position FROM staff_positions WHERE staff_id = $1;', [req.params.id]);
    const led = await database.query<{ id: string; name: string }>('SELECT id, name FROM departments WHERE head_staff_id = $1;', [req.params.id]);
    const classTeacher = await database.query<{ id: string; title: string }>('SELECT id, title FROM classes WHERE class_teacher_id = $1 AND is_active;', [req.params.id]);
    return {
      staff: rows[0],
      assignments: assignments.rows,
      positions: positions.rows.map((p) => ({ id: p.position, label: POSITIONS[p.position]?.label || p.position })),
      departments_led: led.rows,
      class_teacher_of: classTeacher.rows,
    };
  })
);

/** Creates a pending login for a staff record. The invitation is sent separately, after commit. */
async function createStaffLogin(db: Queryable, req: AuthedRequest, staff: any, role: string) {
  if (!LOGIN_ROLES.includes(role as any)) throw badRequest('Choose a valid system role.');
  if (!staff.email && !normalizePhone(staff.phone)) throw badRequest('Add an email address or phone number to send the invitation to.');
  const userId = newId('usr');
  await createUserAccount(db, {
    id: userId,
    schoolId: req.user.school_id,
    email: staff.email,
    phone: staff.phone,
    firstName: staff.first_name,
    lastName: staff.last_name,
    role: role as any,
    invitedBy: req.user.name,
    jobTitle: staff.job_title,
  });
  await db.query('UPDATE teachers SET user_id = $1 WHERE id = $2;', [userId, staff.id]);
  await audit(req.user, 'STAFF_LOGIN_CREATED', 'staff', staff.id, { role }, db);
  return userId;
}

const STAFF_TYPE_FOR_ROLE: Record<string, 'teaching' | 'non_teaching'> = {
  teacher: 'teaching',
  principal: 'teaching',
  deputy_principal: 'teaching',
};

/**
 * One step "invite a colleague": creates the staff record and a pending login with the chosen
 * role, then sends the invitation link by email/SMS.
 */
peopleRouter.post(
  '/team/invite',
  allow(['admin', 'super_admin', 'principal', 'deputy_principal']),
  handle(async (req, res) => {
    const values = validate(req.body, {
      first_name: { type: 'string', required: true, max: 128, label: 'first name' },
      last_name: { type: 'string', required: true, max: 128, label: 'last name' },
      email: { type: 'email' },
      phone: { type: 'phone' },
      role: { type: 'enum', required: true, values: LOGIN_ROLES },
      job_title: { type: 'string', max: 128, label: 'job title' },
      department: { type: 'string', max: 128 },
    });
    if (!values.email && !values.phone) throw badRequest('Add an email address or phone number to send the invitation to.');
    if (values.role === 'admin' && !hasRole(req.user, ['admin', 'super_admin', 'principal'])) {
      throw forbidden('Only administrators can invite another administrator.');
    }
    const staff = {
      id: newId('stf'),
      staff_id: await nextNumber('staff', 'STF'),
      first_name: values.first_name,
      last_name: values.last_name,
      email: values.email,
      phone: values.phone,
      job_title: values.job_title || null,
      department: values.department || null,
      staff_type: STAFF_TYPE_FOR_ROLE[values.role] || (values.role === 'admin' ? 'non_teaching' : 'non_teaching'),
      status: 'active',
      date_joined: new Date().toISOString().slice(0, 10),
    };
    const userId = await database.transaction(async (tx) => {
      const insert = insertSql('teachers', staff);
      await tx.query(insert.sql, insert.params);
      await audit(req.user, 'STAFF_CREATED', 'staff', staff.id, { staff_id: staff.staff_id }, tx);
      return createStaffLogin(tx, req, staff, values.role);
    });
    await syncDepartments();
    res.status(201);
    return { staff_id: staff.id, invitation: await sendInvitation(req, req.user, userId) };
  })
);

peopleRouter.post(
  '/staff',
  allow(ROLES.leadership),
  handle(async (req, res) => {
    const values = validate(req.body, staffSchema);
    if (!hasRole(req.user, ROLES.finance)) delete values.basic_salary;
    const record = {
      ...values,
      id: newId('stf'),
      staff_id: values.staff_id || (await nextNumber('staff', 'STF')),
      staff_type: values.staff_type || 'teaching',
      status: values.status || 'active',
      date_joined: values.date_joined || new Date().toISOString().slice(0, 10),
    };
    const loginRole = str(req.body?.login_role);
    const { staff, userId } = await database.transaction(async (tx) => {
      const insert = insertSql('teachers', record);
      const { rows } = await tx.query(insert.sql, insert.params);
      await audit(req.user, 'STAFF_CREATED', 'staff', record.id, { staff_id: record.staff_id }, tx);
      return { staff: rows[0], userId: loginRole ? await createStaffLogin(tx, req, rows[0], loginRole) : null };
    });
    await syncDepartments();
    res.status(201);
    return { staff, invitation: userId ? await sendInvitation(req, req.user, userId) : null };
  })
);

peopleRouter.patch(
  '/staff/:id',
  allow(ROLES.leadership),
  handle(async (req) => {
    const values = validate(req.body, staffSchema, true);
    if (!hasRole(req.user, ROLES.finance)) delete values.basic_salary;
    if (values.first_name === null || values.last_name === null) throw badRequest('Names cannot be empty.');
    if (values.staff_id === null) delete values.staff_id;
    const set = updateSet(values);
    if (set.empty) return { success: true };
    const { rows } = await database.query<any>(`UPDATE teachers SET ${set.sql} WHERE id = $${set.params.length + 1} RETURNING *;`, [
      ...set.params,
      req.params.id,
    ]);
    if (!rows[0]) throw notFound('Staff member');
    // Keep the linked login in step.
    if (rows[0].user_id) {
      if (values.first_name || values.last_name) {
        await database.query('UPDATE users SET first_name = $1, last_name = $2 WHERE id = $3;', [
          rows[0].first_name,
          rows[0].last_name,
          rows[0].user_id,
        ]);
      }
      if (values.email !== undefined || values.phone !== undefined) {
        const current = (await database.query<any>('SELECT email, phone FROM users WHERE id = $1;', [rows[0].user_id])).rows[0];
        const email = values.email !== undefined ? values.email : current?.email;
        const phone = values.phone !== undefined ? normalizePhone(values.phone) : current?.phone;
        if (!email && !phone) throw badRequest('Keep an email address or phone number so this person can still sign in.');
        await database.query('UPDATE users SET email = $1, phone = $2 WHERE id = $3;', [email, phone, rows[0].user_id]);
        await syncDirectory(database, req.user.school_id, rows[0].user_id, email, phone);
      }
      if (values.status === 'exited' || values.status === 'suspended') {
        await database.query(`UPDATE users SET status = 'suspended' WHERE id = $1;`, [rows[0].user_id]);
      }
    }
    await syncDepartments();
    await audit(req.user, 'STAFF_UPDATED', 'staff', String(req.params.id), { fields: Object.keys(values) });
    return { staff: rows[0] };
  })
);

peopleRouter.post(
  '/staff/:id/invite',
  allow(ROLES.leadership),
  handle(async (req) => {
    const { rows } = await database.query<any>('SELECT * FROM teachers WHERE id = $1;', [req.params.id]);
    const staff = rows[0];
    if (!staff) throw notFound('Staff member');
    if (staff.user_id) {
      const user = (await database.query<any>('SELECT status FROM users WHERE id = $1;', [staff.user_id])).rows[0];
      if (user?.status !== 'pending') throw conflict('This staff member already has an active login.');
      return sendInvitation(req, req.user, staff.user_id); // resend
    }
    const userId = await database.transaction((tx) =>
      createStaffLogin(tx, req, staff, str(req.body?.role) || (staff.staff_type === 'teaching' ? 'teacher' : 'staff'))
    );
    return sendInvitation(req, req.user, userId);
  })
);

/* ================================================================== */
/* User accounts                                                        */
/* ================================================================== */

peopleRouter.get(
  '/users',
  allow(['admin', 'super_admin', 'principal', 'board']),
  handle(async () => {
    const { rows } = await database.query(
      `SELECT id, email, first_name, last_name, role, status, phone, last_login_at, created_at, must_change_password,
              invited_at, invited_by, job_title
       FROM users ORDER BY (status = 'pending') DESC, role, first_name;`
    );
    return { users: rows };
  })
);

peopleRouter.patch(
  '/users/:id',
  allow(['admin', 'super_admin', 'principal']),
  handle(async (req) => {
    if (req.params.id === req.user.id) throw badRequest('You cannot change your own role or status.');
    const values = validate(
      req.body,
      {
        role: { type: 'enum', values: [...LOGIN_ROLES, 'parent', 'student'] },
        status: { type: 'enum', values: ['active', 'suspended'] },
      },
      true
    );
    const set = updateSet(values);
    if (set.empty) return { success: true };
    const { rows } = await database.query(`UPDATE users SET ${set.sql}, updated_at = CURRENT_TIMESTAMP WHERE id = $${set.params.length + 1} RETURNING id;`, [
      ...set.params,
      req.params.id,
    ]);
    if (!rows[0]) throw notFound('User');
    await audit(req.user, 'USER_UPDATED', 'users', String(req.params.id), values);
    return { success: true };
  })
);

peopleRouter.post(
  '/users/:id/reset-password',
  allow(['admin', 'super_admin', 'principal']),
  handle(async (req) => {
    // Sends a one-time reset link (or a fresh invitation for someone who never joined).
    const result = await sendPasswordReset(req, req.user.name, req.user.school_id, String(req.params.id));
    await audit(req.user, 'PASSWORD_RESET_LINK_SENT', 'users', String(req.params.id));
    return result;
  })
);

peopleRouter.post(
  '/users/:id/resend-invite',
  allow(['admin', 'super_admin', 'principal', 'deputy_principal']),
  handle(async (req) => sendInvitation(req, req.user, String(req.params.id)))
);

/* ================================================================== */
/* Admissions                                                           */
/* ================================================================== */

const applicationSchema: Schema = {
  first_name: { type: 'string', required: true, max: 128, label: 'first name' },
  last_name: { type: 'string', required: true, max: 128, label: 'last name' },
  date_of_birth: { type: 'date' },
  gender: { type: 'enum', values: ['male', 'female', 'other'] },
  applying_for: { type: 'string', required: true, max: 64, label: 'grade applying for' },
  previous_school: { type: 'string', max: 255 },
  guardian_name: { type: 'string', required: true, max: 255, label: 'guardian name' },
  guardian_phone: { type: 'phone', required: true, label: 'guardian phone' },
  guardian_email: { type: 'email' },
  guardian_relationship: { type: 'string', max: 64 },
  notes: { type: 'text', max: 2000 },
};

peopleRouter.get(
  '/admissions',
  allowOr(ROLES.leadership, ['admissions']),
  handle(async (req) => {
    const status = str(req.query.status);
    const { rows } = await database.query(
      `SELECT * FROM admission_applications ${status ? 'WHERE status = $1' : ''} ORDER BY created_at DESC LIMIT 1000;`,
      status ? [status] : []
    );
    const counts = await database.query(`SELECT status, COUNT(*) AS n FROM admission_applications GROUP BY status;`);
    return { applications: rows, counts: Object.fromEntries(counts.rows.map((r: any) => [r.status, Number(r.n)])) };
  })
);

peopleRouter.post(
  '/admissions',
  allowOr(ROLES.leadership, ['admissions']),
  handle(async (req, res) => {
    const values = validate(req.body, applicationSchema);
    const record = { ...values, id: newId('app'), application_no: await nextNumber('application', 'APP'), source: 'office' };
    const insert = insertSql('admission_applications', record);
    const { rows } = await database.query(insert.sql, insert.params);
    await audit(req.user, 'APPLICATION_CREATED', 'admissions', record.id, { application_no: record.application_no });
    res.status(201);
    return { application: rows[0] };
  })
);

peopleRouter.patch(
  '/admissions/:id',
  allowOr(ROLES.leadership, ['admissions']),
  handle(async (req) => {
    const values = validate(
      req.body,
      {
        ...Object.fromEntries(Object.entries(applicationSchema).map(([k, v]) => [k, { ...v }])),
        status: { type: 'enum', values: ['submitted', 'reviewing', 'interview', 'accepted', 'rejected', 'withdrawn'] },
        interview_date: { type: 'date' },
        decision_notes: { type: 'text', max: 2000 },
      },
      true
    );
    const set = updateSet(values);
    if (set.empty) return { success: true };
    const { rows } = await database.query(
      `UPDATE admission_applications SET ${set.sql}, updated_at = CURRENT_TIMESTAMP
       WHERE id = $${set.params.length + 1} AND status <> 'enrolled' RETURNING *;`,
      [...set.params, req.params.id]
    );
    if (!rows[0]) throw notFound('Open application');
    await audit(req.user, 'APPLICATION_UPDATED', 'admissions', String(req.params.id), values);
    return { application: rows[0] };
  })
);

/** Converts an accepted application into an enrolled student with a linked guardian. */
peopleRouter.post(
  '/admissions/:id/enroll',
  allowOr(ROLES.leadership, ['admissions']),
  handle(async (req) => {
    const classId = str(req.body?.class_id);
    if (!classId) throw badRequest('Choose the class to place this student in.');
    const result = await database.transaction(async (tx) => {
      const { rows } = await tx.query<any>('SELECT * FROM admission_applications WHERE id = $1 FOR UPDATE;', [req.params.id]);
      const app = rows[0];
      if (!app) throw notFound('Application');
      if (app.status === 'enrolled') throw conflict('This applicant has already been enrolled.');
      if (app.status === 'rejected' || app.status === 'withdrawn') throw conflict('Reopen this application before enrolling.');

      const student = await createStudent(
        tx,
        {
          first_name: app.first_name,
          last_name: app.last_name,
          date_of_birth: app.date_of_birth ? new Date(app.date_of_birth).toISOString().slice(0, 10) : null,
          gender: app.gender,
          previous_school: app.previous_school,
          class_id: classId,
        },
        req.user
      );
      const [first, ...rest] = String(app.guardian_name).split(' ');
      await linkGuardian(
        tx,
        student.id,
        { values: { first_name: first, last_name: rest.join(' ') || '-', phone: app.guardian_phone, email: app.guardian_email } },
        app.guardian_relationship || 'Parent',
        true
      );
      await tx.query(
        `UPDATE admission_applications SET status = 'enrolled', student_id = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2;`,
        [student.id, app.id]
      );
      await audit(req.user, 'APPLICATION_ENROLLED', 'admissions', app.id, { student_id: student.id }, tx);
      return student;
    });
    const guardians = req.body?.notify_guardians === false ? [] : await notifyGuardiansOfEnrolment(req, result.id);
    return { student: result, guardians };
  })
);
