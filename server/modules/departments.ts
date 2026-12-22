import { Router } from 'express';
import { database } from '../database.js';
import {
  POSITIONS,
  ROLES,
  allow,
  allowOr,
  audit,
  badRequest,
  conflict,
  currentTerm,
  forbidden,
  handle,
  hasCap,
  hasRole,
  newId,
  notFound,
  validate,
} from '../lib.js';

export const departmentsRouter = Router();

/* ================================================================== */
/* Departments                                                          */
/* ================================================================== */

departmentsRouter.get(
  '/departments',
  allow(ROLES.staff),
  handle(async () => {
    const { rows } = await database.query(
      `SELECT d.id, d.name, d.description, d.head_staff_id,
              h.first_name || ' ' || h.last_name AS head_name, h.job_title AS head_job_title,
              COALESCE((SELECT json_agg(json_build_object('id', t.id, 'name', t.first_name || ' ' || t.last_name, 'job_title', t.job_title) ORDER BY t.first_name)
                        FROM teachers t WHERE t.department = d.name AND t.status = 'active'), '[]') AS members,
              COALESCE((SELECT json_agg(json_build_object('id', s.id, 'name', s.name, 'code', s.code) ORDER BY s.name)
                        FROM subjects s WHERE s.department = d.name), '[]') AS subjects
       FROM departments d LEFT JOIN teachers h ON h.id = d.head_staff_id
       ORDER BY d.name;`
    );
    return { departments: rows };
  })
);

const departmentSchema = {
  name: { type: 'string', required: true, max: 128 },
  head_staff_id: { type: 'id', label: 'head of department' },
  description: { type: 'text', max: 1000 },
} as const;

departmentsRouter.post(
  '/departments',
  allowOr(ROLES.leadership, ['academics']),
  handle(async (req, res) => {
    const values = validate(req.body, departmentSchema as any);
    if (values.head_staff_id) await assertStaff(values.head_staff_id);
    const id = newId('dept');
    await database.query('INSERT INTO departments (id, name, head_staff_id, description) VALUES ($1, $2, $3, $4);', [
      id,
      values.name,
      values.head_staff_id,
      values.description,
    ]);
    await audit(req.user, 'DEPARTMENT_CREATED', 'departments', id, { name: values.name });
    res.status(201);
    return { id };
  })
);

departmentsRouter.patch(
  '/departments/:id',
  allowOr(ROLES.leadership, ['academics']),
  handle(async (req) => {
    const values = validate(req.body, departmentSchema as any, true);
    if (values.name === null) throw badRequest('The department needs a name.');
    const current = (await database.query<any>('SELECT * FROM departments WHERE id = $1;', [req.params.id])).rows[0];
    if (!current) throw notFound('Department');
    if (values.head_staff_id) await assertStaff(values.head_staff_id);
    await database.transaction(async (tx) => {
      await tx.query(
        `UPDATE departments SET name = COALESCE($1, name),
           head_staff_id = CASE WHEN $2::boolean THEN $3 ELSE head_staff_id END,
           description = CASE WHEN $4::boolean THEN $5 ELSE description END
         WHERE id = $6;`,
        [
          values.name ?? null,
          values.head_staff_id !== undefined,
          values.head_staff_id ?? null,
          values.description !== undefined,
          values.description ?? null,
          current.id,
        ]
      );
      // Subjects and staff refer to departments by name: carry a rename across.
      if (values.name && values.name !== current.name) {
        await tx.query('UPDATE subjects SET department = $1 WHERE department = $2;', [values.name, current.name]);
        await tx.query('UPDATE teachers SET department = $1 WHERE department = $2;', [values.name, current.name]);
      }
      await audit(req.user, 'DEPARTMENT_UPDATED', 'departments', current.id, values, tx);
    });
    return { success: true };
  })
);

departmentsRouter.delete(
  '/departments/:id',
  allowOr(ROLES.leadership, ['academics']),
  handle(async (req) => {
    const current = (await database.query<any>('SELECT * FROM departments WHERE id = $1;', [req.params.id])).rows[0];
    if (!current) throw notFound('Department');
    const used = await database.query<any>(
      `SELECT (SELECT COUNT(*) FROM subjects WHERE department = $1) AS subjects, (SELECT COUNT(*) FROM teachers WHERE department = $1 AND status = 'active') AS staff;`,
      [current.name]
    );
    if (Number(used.rows[0].subjects) || Number(used.rows[0].staff)) {
      throw conflict('Move this department’s subjects and staff to another department first.');
    }
    await database.query('DELETE FROM departments WHERE id = $1;', [current.id]);
    await audit(req.user, 'DEPARTMENT_DELETED', 'departments', current.id, { name: current.name });
    return { success: true };
  })
);

/**
 * Department overview for its head, academic leadership and the board: staff and their teaching,
 * and this term's performance and marking progress per subject and class.
 */
departmentsRouter.get(
  '/departments/:id/overview',
  allow(ROLES.staff),
  handle(async (req) => {
    const dept = (await database.query<any>(
      `SELECT d.*, h.first_name || ' ' || h.last_name AS head_name FROM departments d LEFT JOIN teachers h ON h.id = d.head_staff_id WHERE d.id = $1;`,
      [req.params.id]
    )).rows[0];
    if (!dept) throw notFound('Department');
    const leads = req.user.departments_led?.includes(dept.name);
    if (!hasRole(req.user, ROLES.leadership) && !hasCap(req.user, 'academics') && !leads) {
      throw forbidden('Only the head of department and academic leadership can open this overview.');
    }
    const term = await currentTerm();
    const performance = await database.query(
      `SELECT s.id AS subject_id, s.name AS subject, c.id AS class_id, c.title AS class_name,
              t.first_name || ' ' || t.last_name AS teacher,
              ROUND(AVG(r.percentage), 1) AS average,
              COUNT(DISTINCT a.id) AS assessments,
              (SELECT COUNT(*) FROM students st WHERE st.class_id = c.id AND st.status = 'active') AS learners,
              COUNT(DISTINCT r.student_id) AS learners_marked
       FROM subjects s
       JOIN teacher_assignments ta ON ta.subject_id = s.id AND ta.is_active
       JOIN classes c ON c.id = ta.class_id AND c.is_active
       LEFT JOIN teachers t ON t.id = ta.teacher_id
       LEFT JOIN assessments a ON a.subject_id = s.id AND a.class_id = c.id AND a.term_id = $2
       LEFT JOIN results r ON r.assessment_id = a.id
       WHERE s.department = $1
       GROUP BY s.id, s.name, c.id, c.title, t.first_name, t.last_name
       ORDER BY s.name, c.title;`,
      [dept.name, term?.id ?? null]
    );
    const staff = await database.query(
      `SELECT t.id, t.first_name || ' ' || t.last_name AS name, t.job_title, t.phone, t.email,
              (SELECT COUNT(*) FROM teacher_assignments ta WHERE ta.teacher_id = t.id AND ta.is_active) AS lessons_assigned
       FROM teachers t WHERE t.department = $1 AND t.status = 'active' ORDER BY t.first_name;`,
      [dept.name]
    );
    return { department: dept, term, performance: performance.rows, staff: staff.rows };
  })
);

/* ================================================================== */
/* Responsibilities (positions)                                         */
/* ================================================================== */

async function assertStaff(staffId: string) {
  const { rows } = await database.query(`SELECT 1 FROM teachers WHERE id = $1 AND status = 'active';`, [staffId]);
  if (!rows.length) throw badRequest('Choose an active member of staff.');
}

departmentsRouter.get(
  '/positions',
  allow(ROLES.staff),
  handle(async () => {
    const holders = await database.query<any>(
      `SELECT sp.position, t.id AS staff_id, t.first_name || ' ' || t.last_name AS name, t.job_title, t.phone, t.email,
              (t.user_id IS NOT NULL) AS has_login
       FROM staff_positions sp JOIN teachers t ON t.id = sp.staff_id WHERE t.status = 'active'
       ORDER BY t.first_name;`
    );
    const classTeachers = await database.query(
      `SELECT c.id AS class_id, c.title AS class_name, t.id AS staff_id, t.first_name || ' ' || t.last_name AS name
       FROM classes c LEFT JOIN teachers t ON t.id = c.class_teacher_id WHERE c.is_active ORDER BY c.grade, c.title;`
    );
    const byPosition: Record<string, any[]> = {};
    for (const h of holders.rows) (byPosition[h.position] ||= []).push(h);
    return {
      positions: Object.entries(POSITIONS).map(([id, p]) => ({ id, ...p, holders: byPosition[id] || [] })),
      class_teachers: classTeachers.rows,
    };
  })
);

/** Sets who holds a responsibility. Only the administrator or principal can appoint. */
departmentsRouter.put(
  '/positions/:position',
  allow(['admin', 'super_admin', 'principal']),
  handle(async (req) => {
    const position = String(req.params.position);
    const def = POSITIONS[position];
    if (!def) throw notFound('Responsibility');
    const ids: string[] = Array.isArray(req.body?.staff_ids) ? [...new Set<string>(req.body.staff_ids.map(String))] : [];
    if (def.single && ids.length > 1) throw badRequest(`Only one person can be ${def.label}.`);
    for (const id of ids) await assertStaff(id);

    await database.transaction(async (tx) => {
      await tx.query('DELETE FROM staff_positions WHERE position = $1 AND NOT (staff_id = ANY($2));', [position, ids]);
      for (const id of ids) {
        await tx.query(
          `INSERT INTO staff_positions (id, staff_id, position, assigned_by) VALUES ($1, $2, $3, $4)
           ON CONFLICT (staff_id, position) DO NOTHING;`,
          [newId('pos'), id, position, req.user.name]
        );
      }
      // The head teacher's name is part of the school's official record.
      if (position === 'principal' && ids[0]) {
        const head = (await tx.query<any>(`SELECT first_name || ' ' || last_name AS name FROM teachers WHERE id = $1;`, [ids[0]])).rows[0];
        await tx.query('UPDATE public.schools SET head_teacher_name = $1 WHERE id = $2;', [head?.name, req.user.school_id]);
      }
      await audit(req.user, 'RESPONSIBILITY_ASSIGNED', 'staff', position, { position: def.label, staff_ids: ids }, tx);
    });
    return { success: true };
  })
);
