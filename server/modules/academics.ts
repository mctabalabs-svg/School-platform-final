import { Router } from 'express';
import { database, Queryable } from '../database.js';
import { assertStudentAccess, linkedStudentIds } from '../auth.js';
import { syncDepartments } from '../schema.js';
import {
  AuthedRequest,
  ROLES,
  SessionUser,
  allow,
  allowOr,
  hasCap,
  audit,
  badRequest,
  conflict,
  currentTerm,
  forbidden,
  getSettings,
  handle,
  hasRole,
  insertSql,
  newId,
  notFound,
  str,
  updateSet,
  validate,
} from '../lib.js';

export const academicsRouter = Router();

/* ================================================================== */
/* Helpers                                                              */
/* ================================================================== */

/** Active students in a class (homeroom), plus legacy subject enrollments. */
export async function classRoster(classId: string, db: Queryable = database) {
  const { rows } = await db.query<any>(
    `SELECT s.id, s.student_id, s.first_name, s.last_name, s.gender, s.avatar_url
     FROM students s
     WHERE s.status = 'active' AND (s.class_id = $1 OR s.id IN (SELECT student_id FROM enrollments WHERE class_id = $1))
     ORDER BY s.last_name, s.first_name;`,
    [classId]
  );
  return rows;
}

async function teacherProfileId(user: SessionUser) {
  if (user.profile_id && user.role !== 'admin') return user.profile_id;
  const { rows } = await database.query<{ id: string }>('SELECT id FROM teachers WHERE user_id = $1 LIMIT 1;', [user.id]);
  return rows[0]?.id ?? null;
}

/** Leadership can act on any class; teachers only on classes they lead or teach. */
async function assertClassAccess(user: SessionUser, classId: string, subjectId?: string) {
  if (hasRole(user, ROLES.leadership)) return;
  // Director of Studies, Deputy – Academics, Exams officer: every class.
  if (hasCap(user, 'academics')) return;
  // Heads of department: any class, for their department's subjects.
  if (subjectId && user.departments_led?.length) {
    const { rows } = await database.query('SELECT 1 FROM subjects WHERE id = $1 AND department = ANY($2) LIMIT 1;', [subjectId, user.departments_led]);
    if (rows.length) return;
  }
  if (user.role !== 'teacher') throw forbidden();
  const teacherId = await teacherProfileId(user);
  if (!teacherId) throw forbidden('Your login is not linked to a staff profile.');
  const { rows } = await database.query(
    `SELECT 1 FROM classes WHERE id = $1 AND class_teacher_id = $2
     UNION ALL
     SELECT 1 FROM teacher_assignments WHERE class_id = $1 AND teacher_id = $2 AND is_active
       ${subjectId ? 'AND subject_id = $3' : ''}
     LIMIT 1;`,
    subjectId ? [classId, teacherId, subjectId] : [classId, teacherId]
  );
  if (!rows.length) throw forbidden('You are not assigned to this class.');
}

export function gradeFor(percentage: number, scale: any[]) {
  const sorted = [...(scale || [])].sort((a, b) => b.min - a.min);
  return sorted.find((band) => percentage >= band.min) || sorted[sorted.length - 1] || { grade: '-', cbc: null, remark: '' };
}

const toDate = (value: unknown) => (value ? new Date(value as string).toISOString().slice(0, 10) : null);

/* ================================================================== */
/* Academic years & terms                                               */
/* ================================================================== */

academicsRouter.get(
  '/academic-years',
  handle(async () => {
    const years = await database.query(`SELECT * FROM academic_years ORDER BY start_date DESC NULLS LAST, name DESC;`);
    const terms = await database.query(`SELECT * FROM terms ORDER BY start_date NULLS LAST, name;`);
    return { years: years.rows, terms: terms.rows };
  })
);

academicsRouter.post(
  '/academic-years',
  allowOr(ROLES.leadership, ['academics']),
  handle(async (req, res) => {
    const values = validate(req.body, {
      name: { type: 'string', required: true, max: 64 },
      start_date: { type: 'date', required: true },
      end_date: { type: 'date', required: true },
      is_current: { type: 'boolean' },
    });
    if (values.end_date <= values.start_date) throw badRequest('The end date must be after the start date.');
    const id = newId('ay');
    await database.transaction(async (tx) => {
      if (values.is_current) await tx.query('UPDATE academic_years SET is_current = FALSE;');
      await tx.query(
        `INSERT INTO academic_years (id, name, start_date, end_date, is_current) VALUES ($1, $2, $3, $4, $5);`,
        [id, values.name, values.start_date, values.end_date, Boolean(values.is_current)]
      );
      // Optionally create terms in the same step.
      if (Array.isArray(req.body?.terms)) {
        for (const raw of req.body.terms) {
          const term = validate(raw, {
            name: { type: 'string', required: true, max: 128 },
            start_date: { type: 'date', required: true },
            end_date: { type: 'date', required: true },
          });
          await tx.query(
            `INSERT INTO terms (id, name, academic_year, academic_year_id, start_date, end_date, is_active)
             VALUES ($1, $2, $3, $4, $5, $6, FALSE);`,
            [newId('term'), term.name, values.name, id, term.start_date, term.end_date]
          );
        }
      }
    });
    await audit(req.user, 'ACADEMIC_YEAR_CREATED', 'academics', id, { name: values.name });
    res.status(201);
    return { id };
  })
);

academicsRouter.post(
  '/academic-years/:id/current',
  allowOr(ROLES.leadership, ['academics']),
  handle(async (req) => {
    await database.transaction(async (tx) => {
      await tx.query('UPDATE academic_years SET is_current = FALSE;');
      const { rows } = await tx.query('UPDATE academic_years SET is_current = TRUE WHERE id = $1 RETURNING id;', [req.params.id]);
      if (!rows.length) throw notFound('Academic year');
    });
    return { success: true };
  })
);

academicsRouter.post(
  '/terms',
  allowOr(ROLES.leadership, ['academics']),
  handle(async (req, res) => {
    const values = validate(req.body, {
      name: { type: 'string', required: true, max: 128 },
      academic_year_id: { type: 'id', required: true, label: 'academic year' },
      start_date: { type: 'date', required: true },
      end_date: { type: 'date', required: true },
    });
    const year = await database.query<any>('SELECT name FROM academic_years WHERE id = $1;', [values.academic_year_id]);
    if (!year.rows[0]) throw badRequest('Choose a valid academic year.');
    const id = newId('term');
    await database.query(
      `INSERT INTO terms (id, name, academic_year, academic_year_id, start_date, end_date, is_active)
       VALUES ($1, $2, $3, $4, $5, $6, FALSE);`,
      [id, values.name, year.rows[0].name, values.academic_year_id, values.start_date, values.end_date]
    );
    res.status(201);
    return { id };
  })
);

academicsRouter.patch(
  '/terms/:id',
  allowOr(ROLES.leadership, ['academics']),
  handle(async (req) => {
    const values = validate(
      req.body,
      { name: { type: 'string', max: 128 }, start_date: { type: 'date' }, end_date: { type: 'date' } },
      true
    );
    const set = updateSet(values);
    if (!set.empty) {
      await database.query(`UPDATE terms SET ${set.sql} WHERE id = $${set.params.length + 1};`, [...set.params, req.params.id]);
    }
    return { success: true };
  })
);

academicsRouter.post(
  '/terms/:id/activate',
  allowOr(ROLES.leadership, ['academics']),
  handle(async (req) => {
    await database.transaction(async (tx) => {
      await tx.query('UPDATE terms SET is_active = FALSE;');
      const { rows } = await tx.query<any>('UPDATE terms SET is_active = TRUE WHERE id = $1 RETURNING academic_year_id;', [req.params.id]);
      if (!rows.length) throw notFound('Term');
      if (rows[0].academic_year_id) {
        await tx.query('UPDATE academic_years SET is_current = (id = $1);', [rows[0].academic_year_id]);
      }
    });
    await audit(req.user, 'TERM_ACTIVATED', 'academics', String(req.params.id));
    return { success: true };
  })
);

academicsRouter.delete(
  '/terms/:id',
  allowOr(ROLES.leadership, ['academics']),
  handle(async (req) => {
    const used = await database.query(
      `SELECT (SELECT COUNT(*) FROM assessments WHERE term_id = $1) + (SELECT COUNT(*) FROM invoices WHERE term_id = $1)
              + (SELECT COUNT(*) FROM attendance WHERE term_id = $1) AS n;`,
      [req.params.id]
    );
    if (Number(used.rows[0].n) > 0) throw conflict('This term already has attendance, assessments or invoices.');
    await database.query('DELETE FROM terms WHERE id = $1;', [req.params.id]);
    return { success: true };
  })
);

/* ================================================================== */
/* Classes                                                              */
/* ================================================================== */

const classSchema = {
  code: { type: 'string', max: 64 },
  title: { type: 'string', required: true, max: 255, label: 'class name' },
  grade: { type: 'string', required: true, max: 64 },
  stream: { type: 'string', max: 64 },
  class_teacher_id: { type: 'id', label: 'class teacher' },
  room: { type: 'string', max: 64 },
  capacity: { type: 'int', min: 1, max: 500 },
  is_active: { type: 'boolean' },
} as const;

academicsRouter.get(
  '/classes',
  handle(async (req) => {
    let filter = '';
    const params: any[] = [];
    if (req.query.mine === 'true' && req.user.role === 'teacher') {
      const teacherId = await teacherProfileId(req.user);
      params.push(teacherId);
      filter = `AND (c.class_teacher_id = $1 OR c.id IN (SELECT class_id FROM teacher_assignments WHERE teacher_id = $1 AND is_active))`;
    }
    const { rows } = await database.query(
      `SELECT c.*, t.first_name || ' ' || t.last_name AS class_teacher_name,
              (SELECT COUNT(*) FROM students s WHERE s.class_id = c.id AND s.status = 'active')
                + (SELECT COUNT(*) FROM enrollments e JOIN students s2 ON s2.id = e.student_id
                   WHERE e.class_id = c.id AND s2.status = 'active' AND (s2.class_id IS NULL OR s2.class_id <> c.id)) AS student_count,
              (SELECT COUNT(*) FROM teacher_assignments ta WHERE ta.class_id = c.id AND ta.is_active) AS subject_count
       FROM classes c LEFT JOIN teachers t ON t.id = c.class_teacher_id
       WHERE c.is_active = TRUE ${filter}
       ORDER BY c.grade, c.title;`,
      params
    );
    return { classes: rows };
  })
);

academicsRouter.get(
  '/classes/:id',
  allow(ROLES.staff),
  handle(async (req) => {
    const { rows } = await database.query<any>(
      `SELECT c.*, t.first_name || ' ' || t.last_name AS class_teacher_name
       FROM classes c LEFT JOIN teachers t ON t.id = c.class_teacher_id WHERE c.id = $1;`,
      [req.params.id]
    );
    if (!rows[0]) throw notFound('Class');
    const roster = await classRoster(String(req.params.id));
    const subjects = await database.query(
      `SELECT ta.id, ta.subject_id, ta.teacher_id, s.name AS subject_name, s.code AS subject_code,
              t.first_name || ' ' || t.last_name AS teacher_name
       FROM teacher_assignments ta JOIN subjects s ON s.id = ta.subject_id JOIN teachers t ON t.id = ta.teacher_id
       WHERE ta.class_id = $1 AND ta.is_active ORDER BY s.name;`,
      [req.params.id]
    );
    return { class: rows[0], students: roster, subjects: subjects.rows };
  })
);

academicsRouter.post(
  '/classes',
  allowOr(ROLES.leadership, ['academics']),
  handle(async (req, res) => {
    const values = validate(req.body, classSchema as any);
    const record: Record<string, any> = {
      ...values,
      id: newId('cls'),
      code: values.code || `${values.grade}${values.stream ? '-' + values.stream : ''}`.toUpperCase().replace(/\s+/g, ''),
      capacity: values.capacity || 45,
    };
    const insert = insertSql('classes', record);
    const { rows } = await database.query(insert.sql, insert.params);
    await audit(req.user, 'CLASS_CREATED', 'classes', record.id, { title: record.title });
    res.status(201);
    return { class: rows[0] };
  })
);

/** Creates many classes at once, e.g. Grades 1–6 × streams East/West. */
academicsRouter.post(
  '/classes/bulk',
  allowOr(ROLES.leadership, ['academics']),
  handle(async (req) => {
    const grades: string[] = Array.isArray(req.body?.grades) ? req.body.grades.map(String).filter(Boolean) : [];
    const streams: string[] = Array.isArray(req.body?.streams) ? req.body.streams.map(String).filter(Boolean) : [];
    if (!grades.length) throw badRequest('Choose at least one grade.');
    if (grades.length * Math.max(streams.length, 1) > 200) throw badRequest('That would create too many classes at once.');
    let created = 0;
    for (const grade of grades) {
      for (const stream of streams.length ? streams : [null]) {
        const title = stream ? `${grade} ${stream}` : grade;
        const code = title.toUpperCase().replace(/\s+/g, '-').slice(0, 64);
        const result = await database.query(
          `INSERT INTO classes (id, code, title, grade, stream, capacity) VALUES ($1, $2, $3, $4, $5, $6)
           ON CONFLICT (code) DO NOTHING RETURNING id;`,
          [newId('cls'), code, title, grade, stream, Number(req.body?.capacity) || 45]
        );
        created += result.rows.length;
      }
    }
    await audit(req.user, 'CLASSES_CREATED', 'classes', null, { created });
    return { created };
  })
);

academicsRouter.patch(
  '/classes/:id',
  allowOr(ROLES.leadership, ['academics']),
  handle(async (req) => {
    const values = validate(req.body, classSchema as any, true);
    const set = updateSet(values);
    if (set.empty) return { success: true };
    const { rows } = await database.query(`UPDATE classes SET ${set.sql} WHERE id = $${set.params.length + 1} RETURNING *;`, [
      ...set.params,
      req.params.id,
    ]);
    if (!rows[0]) throw notFound('Class');
    await audit(req.user, 'CLASS_UPDATED', 'classes', String(req.params.id), values);
    return { class: rows[0] };
  })
);

academicsRouter.delete(
  '/classes/:id',
  allowOr(ROLES.leadership, ['academics']),
  handle(async (req) => {
    const used = await database.query(`SELECT COUNT(*) AS n FROM students WHERE class_id = $1 AND status = 'active';`, [req.params.id]);
    if (Number(used.rows[0].n) > 0) throw conflict('Move the students in this class before removing it.');
    const history = await database.query(
      `SELECT (SELECT COUNT(*) FROM attendance WHERE class_id = $1) + (SELECT COUNT(*) FROM assessments WHERE class_id = $1) AS n;`,
      [req.params.id]
    );
    if (Number(history.rows[0].n) > 0) {
      await database.query('UPDATE classes SET is_active = FALSE WHERE id = $1;', [req.params.id]);
    } else {
      await database.query('DELETE FROM classes WHERE id = $1;', [req.params.id]);
    }
    await audit(req.user, 'CLASS_REMOVED', 'classes', String(req.params.id));
    return { success: true };
  })
);

/* ================================================================== */
/* Subjects & teaching assignments                                      */
/* ================================================================== */

const subjectSchema = {
  code: { type: 'string', required: true, max: 64 },
  name: { type: 'string', required: true, max: 255 },
  department: { type: 'string', required: true, max: 128 },
  curriculum_type: { type: 'enum', values: ['numeric', 'cbc', 'both'] },
  is_core: { type: 'boolean' },
} as const;

academicsRouter.get(
  '/subjects',
  handle(async () => {
    const { rows } = await database.query(
      `SELECT s.*, (SELECT COUNT(DISTINCT class_id) FROM teacher_assignments ta WHERE ta.subject_id = s.id AND ta.is_active) AS class_count
       FROM subjects s ORDER BY s.name;`
    );
    return { subjects: rows };
  })
);

academicsRouter.post(
  '/subjects',
  allowOr(ROLES.leadership, ['academics']),
  handle(async (req, res) => {
    const values = validate(req.body, subjectSchema as any);
    const record = { ...values, id: newId('sub'), code: values.code.toUpperCase() };
    const insert = insertSql('subjects', record);
    const { rows } = await database.query(insert.sql, insert.params);
    await syncDepartments();
    res.status(201);
    return { subject: rows[0] };
  })
);

academicsRouter.patch(
  '/subjects/:id',
  allowOr(ROLES.leadership, ['academics']),
  handle(async (req) => {
    const values = validate(req.body, subjectSchema as any, true);
    const set = updateSet(values);
    if (set.empty) return { success: true };
    const { rows } = await database.query(`UPDATE subjects SET ${set.sql} WHERE id = $${set.params.length + 1} RETURNING *;`, [
      ...set.params,
      req.params.id,
    ]);
    if (!rows[0]) throw notFound('Subject');
    await syncDepartments();
    return { subject: rows[0] };
  })
);

academicsRouter.delete(
  '/subjects/:id',
  allowOr(ROLES.leadership, ['academics']),
  handle(async (req) => {
    const used = await database.query('SELECT COUNT(*) AS n FROM assessments WHERE subject_id = $1;', [req.params.id]);
    if (Number(used.rows[0].n) > 0) throw conflict('This subject has assessments and cannot be removed.');
    await database.query('DELETE FROM subjects WHERE id = $1;', [req.params.id]);
    return { success: true };
  })
);

academicsRouter.get(
  '/teacher-assignments',
  allow(ROLES.staff),
  handle(async (req) => {
    const params: any[] = [];
    const where = ['ta.is_active'];
    for (const key of ['class_id', 'teacher_id', 'subject_id']) {
      if (str(req.query[key])) {
        params.push(req.query[key]);
        where.push(`ta.${key} = $${params.length}`);
      }
    }
    if (req.query.mine === 'true') {
      params.push(await teacherProfileId(req.user));
      where.push(`ta.teacher_id = $${params.length}`);
    }
    const { rows } = await database.query(
      `SELECT ta.*, c.title AS class_name, c.grade, s.name AS subject_name, s.code AS subject_code,
              t.first_name || ' ' || t.last_name AS teacher_name
       FROM teacher_assignments ta
       JOIN classes c ON c.id = ta.class_id JOIN subjects s ON s.id = ta.subject_id JOIN teachers t ON t.id = ta.teacher_id
       WHERE ${where.join(' AND ')} ORDER BY c.grade, c.title, s.name;`,
      params
    );
    return { assignments: rows };
  })
);

academicsRouter.post(
  '/teacher-assignments',
  allowOr(ROLES.leadership, ['academics']),
  handle(async (req, res) => {
    const values = validate(req.body, {
      teacher_id: { type: 'id', required: true, label: 'teacher' },
      class_id: { type: 'id', required: true, label: 'class' },
      subject_id: { type: 'id', required: true, label: 'subject' },
    });
    // One teacher per subject per class: replace any existing assignment.
    await database.transaction(async (tx) => {
      await tx.query('DELETE FROM teacher_assignments WHERE class_id = $1 AND subject_id = $2;', [values.class_id, values.subject_id]);
      await tx.query(
        `INSERT INTO teacher_assignments (id, teacher_id, class_id, subject_id, is_active) VALUES ($1, $2, $3, $4, TRUE);`,
        [newId('ta'), values.teacher_id, values.class_id, values.subject_id]
      );
    });
    await audit(req.user, 'TEACHER_ASSIGNED', 'academics', null, values);
    res.status(201);
    return { success: true };
  })
);

academicsRouter.delete(
  '/teacher-assignments/:id',
  allowOr(ROLES.leadership, ['academics']),
  handle(async (req) => {
    await database.query('DELETE FROM teacher_assignments WHERE id = $1;', [req.params.id]);
    return { success: true };
  })
);

/* ================================================================== */
/* Timetable                                                            */
/* ================================================================== */

academicsRouter.get(
  '/timetable/periods',
  handle(async () => {
    const { rows } = await database.query('SELECT * FROM timetable_periods ORDER BY sort_order, start_time;');
    return { periods: rows };
  })
);

academicsRouter.put(
  '/timetable/periods',
  allowOr(ROLES.leadership, ['academics']),
  handle(async (req) => {
    const periods = req.body?.periods;
    if (!Array.isArray(periods) || !periods.length) throw badRequest('Add at least one period.');
    await database.transaction(async (tx) => {
      const keep: string[] = [];
      for (const [i, raw] of periods.entries()) {
        const p = validate(raw, {
          id: { type: 'id' },
          name: { type: 'string', required: true, max: 64 },
          start_time: { type: 'time', required: true, label: 'start time' },
          end_time: { type: 'time', required: true, label: 'end time' },
          is_break: { type: 'boolean' },
        });
        if (p.end_time <= p.start_time) throw badRequest(`${p.name}: the end time must be after the start time.`);
        const id = p.id || newId('per');
        keep.push(id);
        await tx.query(
          `INSERT INTO timetable_periods (id, name, start_time, end_time, is_break, sort_order) VALUES ($1, $2, $3, $4, $5, $6)
           ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, start_time = EXCLUDED.start_time, end_time = EXCLUDED.end_time,
             is_break = EXCLUDED.is_break, sort_order = EXCLUDED.sort_order;`,
          [id, p.name, p.start_time, p.end_time, Boolean(p.is_break), i]
        );
      }
      await tx.query('DELETE FROM timetable_periods WHERE NOT (id = ANY($1));', [keep]);
    });
    return { success: true };
  })
);

academicsRouter.get(
  '/timetable',
  handle(async (req) => {
    let classId = str(req.query.class_id);
    let teacherId = str(req.query.teacher_id);

    // Portal users see their own timetable.
    if (req.user.role === 'student' || req.user.role === 'parent') {
      const ids = await linkedStudentIds(req.user);
      const studentId = str(req.query.student_id) || ids[0];
      if (!studentId || !ids.includes(studentId)) return { entries: [] };
      const { rows } = await database.query<any>('SELECT class_id FROM students WHERE id = $1;', [studentId]);
      classId = rows[0]?.class_id;
      teacherId = undefined;
    } else if (req.query.mine === 'true') {
      teacherId = (await teacherProfileId(req.user)) || undefined;
    }
    if (!classId && !teacherId) return { entries: [] };

    const { rows } = await database.query(
      `SELECT e.*, s.name AS subject_name, s.code AS subject_code, t.first_name || ' ' || t.last_name AS teacher_name,
              c.title AS class_name
       FROM timetable_entries e
       LEFT JOIN subjects s ON s.id = e.subject_id
       LEFT JOIN teachers t ON t.id = e.teacher_id
       JOIN classes c ON c.id = e.class_id
       WHERE ${classId ? 'e.class_id = $1' : 'e.teacher_id = $1'}
       ORDER BY e.day_of_week;`,
      [classId || teacherId]
    );
    return { entries: rows };
  })
);

academicsRouter.put(
  '/timetable/entries',
  allowOr(ROLES.leadership, ['academics']),
  handle(async (req) => {
    const values = validate(req.body, {
      class_id: { type: 'id', required: true, label: 'class' },
      day_of_week: { type: 'int', required: true, min: 1, max: 7, label: 'day' },
      period_id: { type: 'id', required: true, label: 'period' },
      subject_id: { type: 'id', label: 'subject' },
      teacher_id: { type: 'id', label: 'teacher' },
      room: { type: 'string', max: 64 },
    });

    if (!values.subject_id) {
      await database.query('DELETE FROM timetable_entries WHERE class_id = $1 AND day_of_week = $2 AND period_id = $3;', [
        values.class_id,
        values.day_of_week,
        values.period_id,
      ]);
      return { success: true, cleared: true };
    }

    let teacherId = values.teacher_id;
    if (!teacherId) {
      const assigned = await database.query<{ teacher_id: string }>(
        'SELECT teacher_id FROM teacher_assignments WHERE class_id = $1 AND subject_id = $2 AND is_active LIMIT 1;',
        [values.class_id, values.subject_id]
      );
      teacherId = assigned.rows[0]?.teacher_id ?? null;
    }
    if (teacherId) {
      const clash = await database.query<any>(
        `SELECT c.title FROM timetable_entries e JOIN classes c ON c.id = e.class_id
         WHERE e.teacher_id = $1 AND e.day_of_week = $2 AND e.period_id = $3 AND e.class_id <> $4 LIMIT 1;`,
        [teacherId, values.day_of_week, values.period_id, values.class_id]
      );
      if (clash.rows[0]) throw conflict(`That teacher is already teaching ${clash.rows[0].title} in this period.`);
    }
    if (values.room) {
      const roomClash = await database.query<any>(
        `SELECT c.title FROM timetable_entries e JOIN classes c ON c.id = e.class_id
         WHERE LOWER(e.room) = LOWER($1) AND e.day_of_week = $2 AND e.period_id = $3 AND e.class_id <> $4 LIMIT 1;`,
        [values.room, values.day_of_week, values.period_id, values.class_id]
      );
      if (roomClash.rows[0]) throw conflict(`${values.room} is already booked by ${roomClash.rows[0].title} in this period.`);
    }

    await database.query(
      `INSERT INTO timetable_entries (id, class_id, day_of_week, period_id, subject_id, teacher_id, room)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (class_id, day_of_week, period_id)
       DO UPDATE SET subject_id = EXCLUDED.subject_id, teacher_id = EXCLUDED.teacher_id, room = EXCLUDED.room;`,
      [newId('tte'), values.class_id, values.day_of_week, values.period_id, values.subject_id, teacherId, values.room]
    );
    return { success: true };
  })
);

/* ================================================================== */
/* Attendance                                                           */
/* ================================================================== */

academicsRouter.get(
  '/attendance/register',
  allowOr(ROLES.academic, ['academics']),
  handle(async (req) => {
    const classId = str(req.query.class_id);
    const date = str(req.query.date) || new Date().toISOString().slice(0, 10);
    if (!classId) throw badRequest('Choose a class.');
    await assertClassAccess(req.user, classId);
    const students = await classRoster(classId);
    const marks = await database.query<any>(
      'SELECT student_id, status, remarks, recorded_by, updated_at FROM attendance WHERE class_id = $1 AND date = $2;',
      [classId, date]
    );
    const byStudent = new Map(marks.rows.map((m) => [m.student_id, m]));
    return {
      date,
      submitted: marks.rows.length > 0,
      students: students.map((s) => ({ ...s, ...(byStudent.get(s.id) || { status: null, remarks: null }) })),
    };
  })
);

academicsRouter.post(
  '/attendance',
  allowOr(ROLES.academic, ['academics']),
  handle(async (req) => {
    const values = validate(req.body, {
      class_id: { type: 'id', required: true, label: 'class' },
      date: { type: 'date', required: true },
    });
    const records = req.body?.records;
    if (!Array.isArray(records) || !records.length) throw badRequest('Mark at least one student.');
    if (values.date > new Date(Date.now() + 86_400_000).toISOString().slice(0, 10)) {
      throw badRequest('Attendance cannot be recorded for a future date.');
    }
    await assertClassAccess(req.user, values.class_id);
    const term = await currentTerm();
    const allowed = new Set(['present', 'absent', 'late', 'excused']);
    const roster = new Set((await classRoster(values.class_id)).map((s) => s.id));

    const breakdown = { present: 0, absent: 0, late: 0, excused: 0 } as Record<string, number>;
    await database.transaction(async (tx) => {
      for (const record of records) {
        if (!roster.has(record?.student_id)) throw badRequest('One of the students is not in this class.');
        if (!allowed.has(record.status)) throw badRequest('Each student must be marked present, absent, late or excused.');
        breakdown[record.status] += 1;
        await tx.query(
          `INSERT INTO attendance (id, student_id, class_id, term_id, date, status, remarks, recorded_by)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
           ON CONFLICT (student_id, date, class_id)
           DO UPDATE SET status = EXCLUDED.status, remarks = EXCLUDED.remarks, recorded_by = EXCLUDED.recorded_by,
                         updated_at = CURRENT_TIMESTAMP;`,
          [
            `${values.class_id}_${record.student_id}_${values.date}`,
            record.student_id,
            values.class_id,
            term?.id || 'unassigned',
            values.date,
            record.status,
            typeof record.remarks === 'string' ? record.remarks.slice(0, 500) : null,
            req.user.name,
          ]
        );
      }
      await audit(req.user, 'ATTENDANCE_RECORDED', 'attendance', values.class_id, { date: values.date, breakdown }, tx);
    });
    return { success: true, breakdown };
  })
);

/** School-wide attendance for a day: which registers are done and overall rates. */
academicsRouter.get(
  '/attendance/summary',
  allow(ROLES.staff),
  handle(async (req) => {
    const date = str(req.query.date) || new Date().toISOString().slice(0, 10);
    const { rows } = await database.query(
      `SELECT c.id, c.title, c.grade, t.first_name || ' ' || t.last_name AS class_teacher_name,
              (SELECT COUNT(*) FROM students s WHERE s.class_id = c.id AND s.status = 'active') AS enrolled,
              COUNT(a.id) AS marked,
              COUNT(a.id) FILTER (WHERE a.status = 'present') AS present,
              COUNT(a.id) FILTER (WHERE a.status = 'absent') AS absent,
              COUNT(a.id) FILTER (WHERE a.status = 'late') AS late,
              COUNT(a.id) FILTER (WHERE a.status = 'excused') AS excused
       FROM classes c
       LEFT JOIN teachers t ON t.id = c.class_teacher_id
       LEFT JOIN attendance a ON a.class_id = c.id AND a.date = $1
       WHERE c.is_active = TRUE
       GROUP BY c.id, c.title, c.grade, t.first_name, t.last_name
       ORDER BY c.grade, c.title;`,
      [date]
    );
    const trend = await database.query(
      `SELECT date, COUNT(*) AS marked, COUNT(*) FILTER (WHERE status IN ('present','late')) AS attended
       FROM attendance WHERE date >= $1 GROUP BY date ORDER BY date;`,
      [new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10)]
    );
    return { date, classes: rows, trend: trend.rows };
  })
);

academicsRouter.get(
  '/attendance/student/:id',
  handle(async (req) => {
    const id = String(req.params.id);
    await assertStudentAccess(req.user, id);
    const { rows } = await database.query(
      `SELECT a.date, a.status, a.remarks, c.title AS class_name FROM attendance a JOIN classes c ON c.id = a.class_id
       WHERE a.student_id = $1 ORDER BY a.date DESC LIMIT 200;`,
      [id]
    );
    return { records: rows };
  })
);

/* ================================================================== */
/* Assessments & gradebook                                              */
/* ================================================================== */

const assessmentSchema = {
  title: { type: 'string', required: true, max: 255 },
  class_id: { type: 'id', required: true, label: 'class' },
  subject_id: { type: 'id', required: true, label: 'subject' },
  term_id: { type: 'id', label: 'term' },
  assessment_type: {
    type: 'enum',
    required: true,
    values: ['CAT', 'MIDTERM', 'END_TERM', 'HOMEWORK', 'PROJECT', 'PRACTICAL', 'STRAND_EVALUATION', 'QUIZ', 'CAT_1', 'PRACTICAL_TASK'],
    label: 'assessment type',
  },
  evaluation_system: { type: 'enum', values: ['numeric', 'cbc'], label: 'grading method' },
  max_score: { type: 'number', min: 1, max: 1000, label: 'maximum score' },
  weightage: { type: 'number', min: 0, max: 100 },
  strand_name: { type: 'string', max: 255 },
  sub_strand: { type: 'string', max: 255 },
  due_date: { type: 'date' },
  instructions: { type: 'text', max: 5000 },
  is_published: { type: 'boolean' },
} as const;

academicsRouter.get(
  '/assessments',
  allowOr(ROLES.academic, ['academics']),
  handle(async (req) => {
    const params: any[] = [];
    const where: string[] = [];
    for (const key of ['class_id', 'subject_id', 'term_id']) {
      if (str(req.query[key])) {
        params.push(req.query[key]);
        where.push(`a.${key} = $${params.length}`);
      }
    }
    if (req.user.role === 'teacher' && !hasCap(req.user, 'academics')) {
      // Own classes, plus every assessment in the departments they head.
      params.push(await teacherProfileId(req.user));
      const teacherParam = params.length;
      params.push(req.user.departments_led || []);
      where.push(
        `((a.class_id, a.subject_id) IN (SELECT class_id, subject_id FROM teacher_assignments WHERE teacher_id = $${teacherParam} AND is_active)
          OR s.department = ANY($${params.length}))`
      );
    }
    const { rows } = await database.query(
      `SELECT a.*, s.name AS subject_name, c.title AS class_name, t.name AS term_name,
              (SELECT COUNT(*) FROM results r WHERE r.assessment_id = a.id) AS results_count,
              (SELECT ROUND(AVG(r.percentage), 1) FROM results r WHERE r.assessment_id = a.id) AS average
       FROM assessments a
       JOIN subjects s ON s.id = a.subject_id JOIN classes c ON c.id = a.class_id
       LEFT JOIN terms t ON t.id = a.term_id
       ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
       ORDER BY a.created_at DESC LIMIT 500;`,
      params
    );
    return { assessments: rows };
  })
);

academicsRouter.post(
  '/assessments',
  allowOr(ROLES.academic, ['academics']),
  handle(async (req, res) => {
    const values = validate(req.body, assessmentSchema as any);
    await assertClassAccess(req.user, values.class_id, values.subject_id);
    const term = values.term_id ? { id: values.term_id } : await currentTerm();
    if (!term) throw badRequest('Set up an academic term before creating assessments.');
    const record: Record<string, any> = {
      ...values,
      id: newId('asm'),
      term_id: term.id,
      evaluation_system: values.evaluation_system || 'numeric',
      max_score: values.max_score || 100,
      weightage: values.weightage ?? 0,
      is_published: values.is_published ?? true,
      created_by: req.user.name,
    };
    const insert = insertSql('assessments', record);
    const { rows } = await database.query(insert.sql, insert.params);
    await audit(req.user, 'ASSESSMENT_CREATED', 'assessments', record.id, { title: record.title });
    res.status(201);
    return { assessment: rows[0] };
  })
);

academicsRouter.patch(
  '/assessments/:id',
  allowOr(ROLES.academic, ['academics']),
  handle(async (req) => {
    const existing = await database.query<any>('SELECT * FROM assessments WHERE id = $1;', [req.params.id]);
    if (!existing.rows[0]) throw notFound('Assessment');
    await assertClassAccess(req.user, existing.rows[0].class_id, existing.rows[0].subject_id);
    const values = validate(req.body, assessmentSchema as any, true);
    delete values.class_id;
    delete values.subject_id;
    const set = updateSet(values);
    if (set.empty) return { success: true };
    const { rows } = await database.query(`UPDATE assessments SET ${set.sql} WHERE id = $${set.params.length + 1} RETURNING *;`, [
      ...set.params,
      req.params.id,
    ]);
    return { assessment: rows[0] };
  })
);

academicsRouter.delete(
  '/assessments/:id',
  allowOr(ROLES.academic, ['academics']),
  handle(async (req) => {
    const existing = await database.query<any>('SELECT * FROM assessments WHERE id = $1;', [req.params.id]);
    if (!existing.rows[0]) throw notFound('Assessment');
    await assertClassAccess(req.user, existing.rows[0].class_id, existing.rows[0].subject_id);
    await database.query('DELETE FROM assessments WHERE id = $1;', [req.params.id]);
    await audit(req.user, 'ASSESSMENT_DELETED', 'assessments', String(req.params.id), { title: existing.rows[0].title });
    return { success: true };
  })
);

academicsRouter.get(
  '/assessments/:id/gradebook',
  allowOr(ROLES.academic, ['academics']),
  handle(async (req) => {
    const { rows } = await database.query<any>(
      `SELECT a.*, s.name AS subject_name, c.title AS class_name FROM assessments a
       JOIN subjects s ON s.id = a.subject_id JOIN classes c ON c.id = a.class_id WHERE a.id = $1;`,
      [req.params.id]
    );
    const assessment = rows[0];
    if (!assessment) throw notFound('Assessment');
    await assertClassAccess(req.user, assessment.class_id, assessment.subject_id);
    const roster = await classRoster(assessment.class_id);
    const results = await database.query<any>('SELECT * FROM results WHERE assessment_id = $1;', [assessment.id]);
    const submissions = await database.query<any>(
      'SELECT student_id, status, submitted_at FROM assignment_submissions WHERE assessment_id = $1;',
      [assessment.id]
    );
    const byStudent = new Map(results.rows.map((r) => [r.student_id, r]));
    const subByStudent = new Map(submissions.rows.map((s) => [s.student_id, s]));
    return {
      assessment,
      students: roster.map((s) => ({
        ...s,
        result: byStudent.get(s.id) || null,
        submission: subByStudent.get(s.id) || null,
      })),
    };
  })
);

academicsRouter.put(
  '/assessments/:id/results',
  allowOr(ROLES.academic, ['academics']),
  handle(async (req) => {
    const { rows } = await database.query<any>('SELECT * FROM assessments WHERE id = $1;', [req.params.id]);
    const assessment = rows[0];
    if (!assessment) throw notFound('Assessment');
    await assertClassAccess(req.user, assessment.class_id, assessment.subject_id);
    const entries = req.body?.results;
    if (!Array.isArray(entries)) throw badRequest('Send the list of results to save.');

    const settings = await getSettings();
    const roster = new Set((await classRoster(assessment.class_id)).map((s) => s.id));
    const maxScore = Number(assessment.max_score) || 100;
    const cbcPercent: Record<string, number> = { EE: 90, ME: 70, AE: 50, BE: 30 };
    let saved = 0;

    await database.transaction(async (tx) => {
      for (const entry of entries) {
        if (!roster.has(entry?.student_id)) throw badRequest('One of the students is not in this class.');
        const comment = typeof entry.comment === 'string' ? entry.comment.slice(0, 1000) : null;
        let raw: number | null = null;
        let pct: number | null = null;
        let rating: string | null = null;

        if (entry.score === null || entry.score === '' || entry.score === undefined) {
          if (assessment.evaluation_system === 'cbc' && entry.cbc_rating) {
            if (!cbcPercent[entry.cbc_rating]) throw badRequest('CBC ratings must be EE, ME, AE or BE.');
            rating = entry.cbc_rating;
            pct = cbcPercent[rating!];
          } else {
            await tx.query('DELETE FROM results WHERE assessment_id = $1 AND student_id = $2;', [assessment.id, entry.student_id]);
            continue;
          }
        } else {
          raw = Number(entry.score);
          if (!Number.isFinite(raw) || raw < 0 || raw > maxScore) {
            throw badRequest(`Scores must be between 0 and ${maxScore}.`);
          }
          pct = Math.round((raw / maxScore) * 10000) / 100;
        }
        const band = gradeFor(pct!, settings.grading_scale);
        rating = rating || band.cbc || null;
        await tx.query(
          `INSERT INTO results (id, assessment_id, student_id, class_id, subject_id, term_id, evaluation_system,
                                raw_score, percentage, grade_letter, cbc_rating, teacher_comment)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
           ON CONFLICT (assessment_id, student_id, term_id)
           DO UPDATE SET raw_score = EXCLUDED.raw_score, percentage = EXCLUDED.percentage, grade_letter = EXCLUDED.grade_letter,
                         cbc_rating = EXCLUDED.cbc_rating, teacher_comment = EXCLUDED.teacher_comment, updated_at = CURRENT_TIMESTAMP;`,
          [
            `res_${assessment.id}_${entry.student_id}`,
            assessment.id,
            entry.student_id,
            assessment.class_id,
            assessment.subject_id,
            assessment.term_id,
            assessment.evaluation_system,
            raw,
            pct,
            band.grade,
            rating,
            comment,
          ]
        );
        saved += 1;
      }
      await audit(req.user, 'RESULTS_SAVED', 'assessments', assessment.id, { saved }, tx);
    });
    return { saved };
  })
);

/* ================================================================== */
/* Report cards                                                         */
/* ================================================================== */

async function buildReportCard(studentId: string, termId: string) {
  const settings = await getSettings();
  const studentRes = await database.query<any>(
    `SELECT s.*, c.title AS class_name, c.grade AS class_grade, t.first_name || ' ' || t.last_name AS class_teacher_name
     FROM students s LEFT JOIN classes c ON c.id = s.class_id LEFT JOIN teachers t ON t.id = c.class_teacher_id
     WHERE s.id = $1;`,
    [studentId]
  );
  const student = studentRes.rows[0];
  if (!student) throw notFound('Student');
  const term = (await database.query<any>('SELECT * FROM terms WHERE id = $1;', [termId])).rows[0];

  const results = await database.query<any>(
    `SELECT sub.id AS subject_id, sub.name AS subject_name, sub.code AS subject_code,
            a.assessment_type, a.weightage, r.percentage, r.teacher_comment, r.cbc_rating
     FROM results r JOIN assessments a ON a.id = r.assessment_id JOIN subjects sub ON sub.id = r.subject_id
     WHERE r.student_id = $1 AND r.term_id = $2 AND a.is_published;`,
    [studentId, termId]
  );

  // Weighted average per subject; falls back to a simple mean when weights are zero.
  const bySubject = new Map<string, { name: string; code: string; items: any[] }>();
  for (const row of results.rows) {
    const entry = bySubject.get(row.subject_id) || { name: row.subject_name, code: row.subject_code, items: [] };
    entry.items.push(row);
    bySubject.set(row.subject_id, entry);
  }
  const subjects = [...bySubject.entries()].map(([id, s]) => {
    const totalWeight = s.items.reduce((sum, i) => sum + Number(i.weightage || 0), 0);
    const score = totalWeight > 0
      ? s.items.reduce((sum, i) => sum + Number(i.percentage) * Number(i.weightage || 0), 0) / totalWeight
      : s.items.reduce((sum, i) => sum + Number(i.percentage), 0) / s.items.length;
    const rounded = Math.round(score * 10) / 10;
    const band = gradeFor(rounded, settings.grading_scale);
    const comment = [...s.items].reverse().find((i) => i.teacher_comment)?.teacher_comment || band.remark;
    return { subject_id: id, subject: s.name, code: s.code, score: rounded, grade: band.grade, cbc: band.cbc, remark: band.remark, comment, assessments: s.items.length };
  });
  subjects.sort((a, b) => a.subject.localeCompare(b.subject));
  const average = subjects.length ? Math.round((subjects.reduce((sum, s) => sum + s.score, 0) / subjects.length) * 10) / 10 : null;

  const attendance = await database.query<any>(
    `SELECT COUNT(*) AS total, COUNT(*) FILTER (WHERE status IN ('present','late')) AS attended,
            COUNT(*) FILTER (WHERE status = 'absent') AS absent
     FROM attendance WHERE student_id = $1 AND term_id = $2;`,
    [studentId, termId]
  );
  const comments = await database.query<any>('SELECT * FROM report_comments WHERE student_id = $1 AND term_id = $2;', [studentId, termId]);

  return {
    student,
    term,
    subjects,
    average,
    overall: average === null ? null : gradeFor(average, settings.grading_scale),
    attendance: attendance.rows[0],
    comments: comments.rows[0] || null,
    school: { name: settings.school_name, motto: settings.motto, address: settings.address, phone: settings.phone, email: settings.email, logo_url: settings.logo_url },
  };
}

academicsRouter.get(
  '/report-cards/student/:id',
  handle(async (req) => {
    const studentId = String(req.params.id);
    await assertStudentAccess(req.user, studentId);
    const termId = str(req.query.term_id) || (await currentTerm())?.id;
    if (!termId) throw badRequest('No academic term has been set up yet.');
    const card = await buildReportCard(studentId, termId);

    // Position in class.
    if (card.student.class_id && card.average !== null) {
      const ranking = await classRanking(card.student.class_id, termId);
      const index = ranking.findIndex((r) => r.student_id === studentId);
      return { ...card, position: index >= 0 ? index + 1 : null, class_size: ranking.length };
    }
    return card;
  })
);

async function classRanking(classId: string, termId: string) {
  const { rows } = await database.query<any>(
    `SELECT r.student_id, AVG(r.percentage) AS average
     FROM results r JOIN students s ON s.id = r.student_id JOIN assessments a ON a.id = r.assessment_id
     WHERE s.class_id = $1 AND r.term_id = $2 AND s.status = 'active' AND a.is_published
     GROUP BY r.student_id ORDER BY average DESC;`,
    [classId, termId]
  );
  return rows;
}

/** Class broadsheet: every student × subject with averages and positions. */
academicsRouter.get(
  '/report-cards/class/:id',
  allowOr(ROLES.academic, ['academics']),
  handle(async (req) => {
    const classId = String(req.params.id);
    await assertClassAccess(req.user, classId);
    const termId = str(req.query.term_id) || (await currentTerm())?.id;
    if (!termId) throw badRequest('No academic term has been set up yet.');
    const settings = await getSettings();
    const roster = await classRoster(classId);
    const scores = await database.query<any>(
      `SELECT r.student_id, r.subject_id, sub.name AS subject_name, sub.code, AVG(r.percentage) AS score
       FROM results r JOIN subjects sub ON sub.id = r.subject_id JOIN assessments a ON a.id = r.assessment_id
       WHERE r.class_id = $1 AND r.term_id = $2 AND a.is_published
       GROUP BY r.student_id, r.subject_id, sub.name, sub.code;`,
      [classId, termId]
    );
    const subjects = new Map<string, { id: string; name: string; code: string }>();
    const grid = new Map<string, Record<string, number>>();
    for (const row of scores.rows) {
      subjects.set(row.subject_id, { id: row.subject_id, name: row.subject_name, code: row.code });
      const scoresFor = grid.get(row.student_id) || {};
      scoresFor[row.subject_id] = Math.round(Number(row.score) * 10) / 10;
      grid.set(row.student_id, scoresFor);
    }
    const students = roster
      .map((s) => {
        const marks = grid.get(s.id) || {};
        const values = Object.values(marks);
        const average = values.length ? Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 10) / 10 : null;
        return { ...s, scores: marks, average, grade: average === null ? null : gradeFor(average, settings.grading_scale).grade };
      })
      .sort((a, b) => (b.average ?? -1) - (a.average ?? -1))
      .map((s, i) => ({ ...s, position: s.average === null ? null : i + 1 }));
    const subjectList = [...subjects.values()].sort((a, b) => a.name.localeCompare(b.name));
    const subjectMeans = Object.fromEntries(
      subjectList.map((sub) => {
        const vals = students.map((s) => s.scores[sub.id]).filter((v) => v !== undefined);
        return [sub.id, vals.length ? Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 10) / 10 : null];
      })
    );
    return { term_id: termId, subjects: subjectList, students, subject_means: subjectMeans };
  })
);

academicsRouter.put(
  '/report-cards/comments',
  allowOr(ROLES.academic, ['academics']),
  handle(async (req) => {
    const values = validate(req.body, {
      student_id: { type: 'id', required: true },
      term_id: { type: 'id', required: true },
      class_teacher_comment: { type: 'text', max: 1000 },
      principal_comment: { type: 'text', max: 1000 },
      conduct: { type: 'string', max: 64 },
      next_term_begins: { type: 'date' },
    });
    const student = await database.query<any>('SELECT class_id FROM students WHERE id = $1;', [values.student_id]);
    if (!student.rows[0]) throw notFound('Student');
    if (student.rows[0].class_id) await assertClassAccess(req.user, student.rows[0].class_id);
    if (values.principal_comment && !hasRole(req.user, ROLES.leadership)) {
      throw forbidden("Only school leadership can write the principal's comment.");
    }
    await database.query(
      `INSERT INTO report_comments (student_id, term_id, class_teacher_comment, principal_comment, conduct, next_term_begins, updated_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (student_id, term_id) DO UPDATE SET
         class_teacher_comment = COALESCE(EXCLUDED.class_teacher_comment, report_comments.class_teacher_comment),
         principal_comment = COALESCE(EXCLUDED.principal_comment, report_comments.principal_comment),
         conduct = COALESCE(EXCLUDED.conduct, report_comments.conduct),
         next_term_begins = COALESCE(EXCLUDED.next_term_begins, report_comments.next_term_begins),
         updated_by = EXCLUDED.updated_by, updated_at = CURRENT_TIMESTAMP;`,
      [values.student_id, values.term_id, values.class_teacher_comment, values.principal_comment, values.conduct, values.next_term_begins, req.user.name]
    );
    return { success: true };
  })
);

/* ================================================================== */
/* Homework / assignments (student portal)                              */
/* ================================================================== */

academicsRouter.get(
  '/assignments',
  handle(async (req) => {
    const ids = hasRole(req.user, ROLES.staff) ? [] : await linkedStudentIds(req.user);
    const studentId = str(req.query.student_id) || ids[0];
    if (!studentId) return { assignments: [] };
    await assertStudentAccess(req.user, studentId);
    const { rows } = await database.query(
      `SELECT a.id, a.title, a.assessment_type, a.due_date, a.instructions, a.max_score, s.name AS subject_name,
              sub.id AS submission_id, sub.status AS submission_status, sub.submitted_at, sub.submission_text, sub.external_link,
              r.raw_score, r.percentage, r.grade_letter, r.cbc_rating, r.teacher_comment
       FROM assessments a
       JOIN subjects s ON s.id = a.subject_id
       JOIN students st ON st.id = $1
       LEFT JOIN assignment_submissions sub ON sub.assessment_id = a.id AND sub.student_id = st.id
       LEFT JOIN results r ON r.assessment_id = a.id AND r.student_id = st.id
       WHERE a.is_published AND (a.class_id = st.class_id OR a.class_id IN (SELECT class_id FROM enrollments WHERE student_id = st.id))
         AND a.assessment_type IN ('HOMEWORK','PROJECT','PRACTICAL','PRACTICAL_TASK','STRAND_EVALUATION','CAT_1','CAT','QUIZ')
       ORDER BY a.due_date NULLS LAST, a.created_at DESC;`,
      [studentId]
    );
    return { assignments: rows };
  })
);

academicsRouter.post(
  '/assignments/:id/submit',
  allow(['student']),
  handle(async (req) => {
    const studentId = req.user.profile_id;
    if (!studentId) throw forbidden('Your login is not linked to a student record.');
    const values = validate(req.body, {
      submission_text: { type: 'text', max: 20000, label: 'answer' },
      external_link: { type: 'string', max: 1000, label: 'link' },
      comments: { type: 'text', max: 2000 },
    });
    if (!values.submission_text && !values.external_link) throw badRequest('Write an answer or add a link to your work.');
    if (values.external_link && !/^https?:\/\//i.test(values.external_link)) throw badRequest('Links must start with http:// or https://');
    const { rows } = await database.query<any>(
      `SELECT a.id FROM assessments a JOIN students s ON s.id = $2
       WHERE a.id = $1 AND a.is_published AND (a.class_id = s.class_id OR a.class_id IN (SELECT class_id FROM enrollments WHERE student_id = s.id));`,
      [req.params.id, studentId]
    );
    if (!rows[0]) throw notFound('Assignment');
    const graded = await database.query('SELECT 1 FROM results WHERE assessment_id = $1 AND student_id = $2;', [req.params.id, studentId]);
    if (graded.rows.length) throw conflict('This assignment has already been marked.');
    await database.query(
      `INSERT INTO assignment_submissions (id, assessment_id, student_id, submission_text, external_link, comments, status)
       VALUES ($1, $2, $3, $4, $5, $6, 'submitted')
       ON CONFLICT (assessment_id, student_id) DO UPDATE SET submission_text = EXCLUDED.submission_text,
         external_link = EXCLUDED.external_link, comments = EXCLUDED.comments, status = 'submitted', updated_at = CURRENT_TIMESTAMP;`,
      [newId('sbm'), req.params.id, studentId, values.submission_text, values.external_link, values.comments]
    );
    return { success: true };
  })
);

academicsRouter.get(
  '/assessments/:id/submissions',
  allowOr(ROLES.academic, ['academics']),
  handle(async (req) => {
    const { rows } = await database.query<any>('SELECT * FROM assessments WHERE id = $1;', [req.params.id]);
    if (!rows[0]) throw notFound('Assessment');
    await assertClassAccess(req.user, rows[0].class_id, rows[0].subject_id);
    const subs = await database.query(
      `SELECT sub.*, s.first_name, s.last_name, s.student_id AS admission_no
       FROM assignment_submissions sub JOIN students s ON s.id = sub.student_id
       WHERE sub.assessment_id = $1 ORDER BY sub.submitted_at DESC;`,
      [req.params.id]
    );
    return { submissions: subs.rows };
  })
);

export { assertClassAccess, teacherProfileId, toDate };
export type { AuthedRequest };
