import { Request, Response, Router } from 'express';
import { database, Queryable, withDatabaseSchema } from '../database.js';
import { assertStudentAccess, linkedStudentIds } from '../auth.js';
import { extractCallbackMetadata, formatKenyanPhoneNumber, initiateStkPush } from '../mpesaService.js';
import {
  ROLES,
  SessionUser,
  allow,
  audit,
  badRequest,
  conflict,
  currentTerm,
  getSettings,
  handle,
  hasRole,
  money,
  newId,
  nextNumber,
  notFound,
  str,
  validate,
} from '../lib.js';
import { BALANCE_SQL } from './people.js';

export const financeRouter = Router();

/* ================================================================== */
/* Fee structures                                                       */
/* ================================================================== */

async function loadStructure(id: string) {
  const { rows } = await database.query<any>(
    `SELECT f.*, t.name AS term_name FROM fee_structures f LEFT JOIN terms t ON t.id = f.term_id WHERE f.id = $1;`,
    [id]
  );
  if (!rows[0]) throw notFound('Fee structure');
  const items = await database.query('SELECT * FROM fee_structure_items WHERE fee_structure_id = $1 ORDER BY sort_order;', [id]);
  return { ...rows[0], items: items.rows, total: items.rows.reduce((s: number, i: any) => s + (i.is_optional ? 0 : Number(i.amount)), 0) };
}

financeRouter.get(
  '/fee-structures',
  allow(ROLES.finance, ROLES.leadership),
  handle(async () => {
    const { rows } = await database.query(
      `SELECT f.*, t.name AS term_name,
              COALESCE((SELECT SUM(amount) FROM fee_structure_items i WHERE i.fee_structure_id = f.id AND NOT i.is_optional), 0) AS total,
              (SELECT COUNT(*) FROM invoices v WHERE v.fee_structure_id = f.id AND v.status = 'issued') AS invoices_issued,
              COALESCE(json_agg(json_build_object('id', i.id, 'name', i.name, 'amount', i.amount, 'is_optional', i.is_optional)
                ORDER BY i.sort_order) FILTER (WHERE i.id IS NOT NULL), '[]') AS items
       FROM fee_structures f
       LEFT JOIN terms t ON t.id = f.term_id
       LEFT JOIN fee_structure_items i ON i.fee_structure_id = f.id
       GROUP BY f.id, t.name ORDER BY f.created_at DESC;`
    );
    return { structures: rows };
  })
);

function parseItems(raw: unknown) {
  if (!Array.isArray(raw) || !raw.length) throw badRequest('Add at least one fee item.');
  return raw.map((item, i) =>
    validate(
      { ...item, sort_order: i },
      {
        name: { type: 'string', required: true, max: 255, label: 'item name' },
        amount: { type: 'number', required: true, min: 0, max: 10_000_000 },
        is_optional: { type: 'boolean' },
        sort_order: { type: 'int' },
      }
    )
  );
}

const structureSchema = {
  name: { type: 'string', required: true, max: 255 },
  term_id: { type: 'id', required: true, label: 'term' },
  grade: { type: 'string', max: 64 },
  boarding_status: { type: 'enum', values: ['day', 'boarder'] },
  due_date: { type: 'date' },
} as const;

financeRouter.post(
  '/fee-structures',
  allow(ROLES.finance),
  handle(async (req, res) => {
    const values = validate(req.body, structureSchema as any);
    const items = parseItems(req.body?.items);
    const id = newId('fs');
    await database.transaction(async (tx) => {
      await tx.query(
        `INSERT INTO fee_structures (id, name, term_id, grade, boarding_status, due_date) VALUES ($1, $2, $3, $4, $5, $6);`,
        [id, values.name, values.term_id, values.grade, values.boarding_status, values.due_date]
      );
      for (const item of items) {
        await tx.query(
          `INSERT INTO fee_structure_items (id, fee_structure_id, name, amount, is_optional, sort_order) VALUES ($1, $2, $3, $4, $5, $6);`,
          [newId('fsi'), id, item.name, item.amount, Boolean(item.is_optional), item.sort_order]
        );
      }
      await audit(req.user, 'FEE_STRUCTURE_CREATED', 'finance', id, { name: values.name }, tx);
    });
    res.status(201);
    return { structure: await loadStructure(id) };
  })
);

financeRouter.put(
  '/fee-structures/:id',
  allow(ROLES.finance),
  handle(async (req) => {
    const id = String(req.params.id);
    await loadStructure(id);
    const values = validate(req.body, structureSchema as any);
    const items = parseItems(req.body?.items);
    await database.transaction(async (tx) => {
      await tx.query(
        `UPDATE fee_structures SET name = $1, term_id = $2, grade = $3, boarding_status = $4, due_date = $5 WHERE id = $6;`,
        [values.name, values.term_id, values.grade, values.boarding_status, values.due_date, id]
      );
      await tx.query('DELETE FROM fee_structure_items WHERE fee_structure_id = $1;', [id]);
      for (const item of items) {
        await tx.query(
          `INSERT INTO fee_structure_items (id, fee_structure_id, name, amount, is_optional, sort_order) VALUES ($1, $2, $3, $4, $5, $6);`,
          [newId('fsi'), id, item.name, item.amount, Boolean(item.is_optional), item.sort_order]
        );
      }
    });
    return { structure: await loadStructure(id) };
  })
);

financeRouter.delete(
  '/fee-structures/:id',
  allow(ROLES.finance),
  handle(async (req) => {
    const used = await database.query(`SELECT COUNT(*) AS n FROM invoices WHERE fee_structure_id = $1 AND status = 'issued';`, [req.params.id]);
    if (Number(used.rows[0].n) > 0) throw conflict('Invoices have been issued from this structure. Void them first.');
    await database.query('DELETE FROM fee_structures WHERE id = $1;', [req.params.id]);
    return { success: true };
  })
);

/** Issues invoices to every matching active student who has not been billed from this structure. */
financeRouter.post(
  '/fee-structures/:id/invoice',
  allow(ROLES.finance),
  handle(async (req) => {
    const structure = await loadStructure(String(req.params.id));
    if (structure.total <= 0) throw badRequest('This fee structure has no compulsory amounts.');
    const settings = await getSettings();
    const params: any[] = [structure.id];
    const filters = [`s.status = 'active'`, `NOT EXISTS (SELECT 1 FROM invoices v WHERE v.student_id = s.id AND v.fee_structure_id = $1 AND v.status = 'issued')`];
    if (structure.grade) {
      params.push(structure.grade);
      filters.push(`c.grade = $${params.length}`);
    }
    if (structure.boarding_status) {
      params.push(structure.boarding_status);
      filters.push(`COALESCE(s.boarding_status, 'day') = $${params.length}`);
    }
    if (Array.isArray(req.body?.class_ids) && req.body.class_ids.length) {
      params.push(req.body.class_ids);
      filters.push(`s.class_id = ANY($${params.length})`);
    }
    const students = await database.query<{ id: string }>(
      `SELECT s.id FROM students s LEFT JOIN classes c ON c.id = s.class_id WHERE ${filters.join(' AND ')};`,
      params
    );
    const compulsory = structure.items.filter((i: any) => !i.is_optional);

    await database.transaction(async (tx) => {
      for (const student of students.rows) {
        const invoiceId = newId('inv');
        await tx.query(
          `INSERT INTO invoices (id, invoice_no, student_id, term_id, fee_structure_id, due_date, total, created_by)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8);`,
          [
            invoiceId,
            await nextNumber('invoice', settings.invoice_prefix || 'INV', tx),
            student.id,
            structure.term_id,
            structure.id,
            structure.due_date,
            structure.total,
            req.user.name,
          ]
        );
        for (const item of compulsory) {
          await tx.query(`INSERT INTO invoice_lines (id, invoice_id, description, amount) VALUES ($1, $2, $3, $4);`, [
            newId('ivl'),
            invoiceId,
            item.name,
            item.amount,
          ]);
        }
      }
      await audit(req.user, 'INVOICES_GENERATED', 'finance', structure.id, { count: students.rows.length, amount: structure.total }, tx);
    });
    return { issued: students.rows.length, amount_each: structure.total };
  })
);

/* ================================================================== */
/* Invoices                                                             */
/* ================================================================== */

financeRouter.get(
  '/invoices',
  handle(async (req) => {
    const params: any[] = [];
    const where: string[] = [];
    if (!hasRole(req.user, ROLES.finance) && !hasRole(req.user, ROLES.leadership)) {
      const ids = await linkedStudentIds(req.user);
      params.push(ids);
      where.push(`v.student_id = ANY($${params.length})`);
    }
    for (const key of ['student_id', 'term_id', 'status']) {
      if (str(req.query[key])) {
        params.push(req.query[key]);
        where.push(`v.${key} = $${params.length}`);
      }
    }
    const { rows } = await database.query(
      `SELECT v.*, s.first_name || ' ' || s.last_name AS student_name, s.student_id AS admission_no, c.title AS class_name,
              t.name AS term_name
       FROM invoices v JOIN students s ON s.id = v.student_id LEFT JOIN classes c ON c.id = s.class_id
       LEFT JOIN terms t ON t.id = v.term_id
       ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
       ORDER BY v.created_at DESC LIMIT 1000;`,
      params
    );
    return { invoices: rows };
  })
);

financeRouter.get(
  '/invoices/:id',
  handle(async (req) => {
    const { rows } = await database.query<any>(
      `SELECT v.*, s.first_name || ' ' || s.last_name AS student_name, s.student_id AS admission_no, c.title AS class_name,
              t.name AS term_name
       FROM invoices v JOIN students s ON s.id = v.student_id LEFT JOIN classes c ON c.id = s.class_id
       LEFT JOIN terms t ON t.id = v.term_id WHERE v.id = $1;`,
      [req.params.id]
    );
    const invoice = rows[0];
    if (!invoice) throw notFound('Invoice');
    await assertStudentAccess(req.user, invoice.student_id);
    const lines = await database.query('SELECT * FROM invoice_lines WHERE invoice_id = $1;', [invoice.id]);
    return { invoice, lines: lines.rows };
  })
);

financeRouter.post(
  '/invoices',
  allow(ROLES.finance),
  handle(async (req, res) => {
    const values = validate(req.body, {
      student_id: { type: 'id', required: true, label: 'student' },
      term_id: { type: 'id' },
      due_date: { type: 'date' },
      notes: { type: 'text', max: 1000 },
    });
    const lines = Array.isArray(req.body?.lines) ? req.body.lines : [];
    if (!lines.length) throw badRequest('Add at least one invoice line.');
    const parsed = lines.map((line: any) =>
      validate(line, {
        description: { type: 'string', required: true, max: 255 },
        amount: { type: 'number', required: true, min: -10_000_000, max: 10_000_000 },
      })
    );
    const total = money(parsed.reduce((sum: number, l: any) => sum + l.amount, 0));
    const student = await database.query('SELECT 1 FROM students WHERE id = $1;', [values.student_id]);
    if (!student.rows.length) throw badRequest('Choose a valid student.');
    const settings = await getSettings();
    const id = newId('inv');
    await database.transaction(async (tx) => {
      await tx.query(
        `INSERT INTO invoices (id, invoice_no, student_id, term_id, due_date, total, notes, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8);`,
        [id, await nextNumber('invoice', settings.invoice_prefix || 'INV', tx), values.student_id, values.term_id || (await currentTerm(tx))?.id, values.due_date, total, values.notes, req.user.name]
      );
      for (const line of parsed) {
        await tx.query(`INSERT INTO invoice_lines (id, invoice_id, description, amount) VALUES ($1, $2, $3, $4);`, [
          newId('ivl'),
          id,
          line.description,
          line.amount,
        ]);
      }
      await audit(req.user, 'INVOICE_CREATED', 'finance', id, { total, student_id: values.student_id }, tx);
    });
    res.status(201);
    return { id };
  })
);

financeRouter.post(
  '/invoices/:id/void',
  allow(ROLES.finance),
  handle(async (req) => {
    const reason = str(req.body?.reason);
    if (!reason) throw badRequest('Give a reason for voiding this invoice.');
    const { rows } = await database.query(
      `UPDATE invoices SET status = 'void', notes = COALESCE(notes || E'\\n', '') || $1 WHERE id = $2 AND status = 'issued' RETURNING id;`,
      [`Voided: ${reason}`, req.params.id]
    );
    if (!rows.length) throw notFound('Issued invoice');
    await audit(req.user, 'INVOICE_VOIDED', 'finance', String(req.params.id), { reason });
    return { success: true };
  })
);

/* ================================================================== */
/* Payments                                                             */
/* ================================================================== */

async function recordPayment(
  db: Queryable,
  actor: SessionUser | { name: string },
  input: { student_id: string; amount: number; method: string; reference?: string | null; paid_at?: string | null; payer_name?: string | null; notes?: string | null; invoice_id?: string | null }
) {
  const settings = await getSettings(db);
  const id = newId('pay');
  const receipt = await nextNumber('receipt', settings.receipt_prefix || 'RCT', db);
  await db.query(
    `INSERT INTO fee_payments (id, receipt_no, student_id, invoice_id, amount, method, reference, paid_at, payer_name, notes, received_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, COALESCE($8::date, CURRENT_DATE), $9, $10, $11);`,
    [id, receipt, input.student_id, input.invoice_id || null, input.amount, input.method, input.reference || null, input.paid_at || null, input.payer_name || null, input.notes || null, actor.name]
  );
  await audit(actor, 'PAYMENT_RECORDED', 'finance', id, { receipt, amount: input.amount, method: input.method, student_id: input.student_id }, db);
  return { id, receipt_no: receipt };
}

financeRouter.get(
  '/payments',
  handle(async (req) => {
    const params: any[] = [];
    const where: string[] = [];
    if (!hasRole(req.user, ROLES.finance) && !hasRole(req.user, ROLES.leadership)) {
      params.push(await linkedStudentIds(req.user));
      where.push(`p.student_id = ANY($${params.length})`);
    }
    if (str(req.query.student_id)) {
      params.push(req.query.student_id);
      where.push(`p.student_id = $${params.length}`);
    }
    if (str(req.query.method)) {
      params.push(req.query.method);
      where.push(`p.method = $${params.length}`);
    }
    if (str(req.query.from)) {
      params.push(req.query.from);
      where.push(`p.paid_at >= $${params.length}`);
    }
    if (str(req.query.to)) {
      params.push(req.query.to);
      where.push(`p.paid_at <= $${params.length}`);
    }
    const { rows } = await database.query(
      `SELECT p.*, s.first_name || ' ' || s.last_name AS student_name, s.student_id AS admission_no, c.title AS class_name
       FROM fee_payments p JOIN students s ON s.id = p.student_id LEFT JOIN classes c ON c.id = s.class_id
       ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
       ORDER BY p.paid_at DESC, p.created_at DESC LIMIT 1000;`,
      params
    );
    return { payments: rows };
  })
);

financeRouter.get(
  '/payments/:id/receipt',
  handle(async (req) => {
    const { rows } = await database.query<any>(
      `SELECT p.*, s.first_name || ' ' || s.last_name AS student_name, s.student_id AS admission_no, c.title AS class_name,
              (${BALANCE_SQL}) AS balance_after
       FROM fee_payments p JOIN students s ON s.id = p.student_id LEFT JOIN classes c ON c.id = s.class_id
       WHERE p.id = $1;`,
      [req.params.id]
    );
    if (!rows[0]) throw notFound('Payment');
    await assertStudentAccess(req.user, rows[0].student_id);
    const settings = await getSettings();
    return {
      payment: rows[0],
      school: { name: settings.school_name, address: settings.address, phone: settings.phone, email: settings.email, logo_url: settings.logo_url, currency: settings.currency },
    };
  })
);

financeRouter.post(
  '/payments',
  allow(ROLES.finance),
  handle(async (req, res) => {
    const values = validate(req.body, {
      student_id: { type: 'id', required: true, label: 'student' },
      amount: { type: 'number', required: true, min: 1, max: 10_000_000 },
      method: { type: 'enum', required: true, values: ['cash', 'bank', 'mpesa', 'cheque', 'card', 'other'] },
      reference: { type: 'string', max: 128 },
      paid_at: { type: 'date', label: 'payment date' },
      payer_name: { type: 'string', max: 255 },
      notes: { type: 'text', max: 1000 },
      invoice_id: { type: 'id' },
    });
    if (values.method !== 'cash' && !values.reference) {
      throw badRequest('Enter the transaction or cheque reference for non-cash payments.');
    }
    if (values.paid_at && values.paid_at > new Date().toISOString().slice(0, 10)) {
      throw badRequest('The payment date cannot be in the future.');
    }
    const student = await database.query('SELECT 1 FROM students WHERE id = $1;', [values.student_id]);
    if (!student.rows.length) throw badRequest('Choose a valid student.');
    if (values.reference) {
      const dupe = await database.query(
        `SELECT receipt_no FROM fee_payments WHERE method = $1 AND reference = $2 AND status = 'completed';`,
        [values.method, values.reference]
      );
      if (dupe.rows[0]) throw conflict(`That reference was already receipted (${(dupe.rows[0] as any).receipt_no}).`);
    }
    const result = await database.transaction((tx) => recordPayment(tx, req.user, values as any));
    res.status(201);
    return result;
  })
);

financeRouter.post(
  '/payments/:id/reverse',
  allow(['admin', 'super_admin', 'principal', 'accountant']),
  handle(async (req) => {
    const reason = str(req.body?.reason);
    if (!reason) throw badRequest('Give a reason for reversing this payment.');
    const { rows } = await database.query(
      `UPDATE fee_payments SET status = 'reversed', notes = COALESCE(notes || E'\\n', '') || $1
       WHERE id = $2 AND status = 'completed' RETURNING receipt_no, amount;`,
      [`Reversed by ${req.user.name}: ${reason}`, req.params.id]
    );
    if (!rows.length) throw notFound('Completed payment');
    await audit(req.user, 'PAYMENT_REVERSED', 'finance', String(req.params.id), { reason, ...(rows[0] as any) });
    return { success: true };
  })
);

/* ================================================================== */
/* Statements, balances, summary                                        */
/* ================================================================== */

financeRouter.get(
  '/statement/:studentId',
  handle(async (req) => {
    const studentId = String(req.params.studentId);
    await assertStudentAccess(req.user, studentId);
    const student = await database.query<any>(
      `SELECT s.id, s.first_name, s.last_name, s.student_id, c.title AS class_name, (${BALANCE_SQL}) AS balance
       FROM students s LEFT JOIN classes c ON c.id = s.class_id WHERE s.id = $1;`,
      [studentId]
    );
    if (!student.rows[0]) throw notFound('Student');
    const entries = await database.query<any>(
      `SELECT * FROM (
         SELECT v.id, v.issue_date AS date, 'invoice' AS type, v.invoice_no AS reference,
                COALESCE(t.name, 'Fees') AS description, v.total AS debit, 0 AS credit, v.created_at
         FROM invoices v LEFT JOIN terms t ON t.id = v.term_id WHERE v.student_id = $1 AND v.status = 'issued'
         UNION ALL
         SELECT p.id, p.paid_at AS date, 'payment' AS type, p.receipt_no AS reference,
                INITCAP(p.method) || COALESCE(' · ' || p.reference, '') AS description, 0 AS debit, p.amount AS credit, p.created_at
         FROM fee_payments p WHERE p.student_id = $1 AND p.status = 'completed'
       ) x ORDER BY date, created_at;`,
      [studentId]
    );
    let running = 0;
    const lines = entries.rows.map((e) => {
      running = money(running + Number(e.debit) - Number(e.credit));
      return { ...e, balance: running };
    });
    const settings = await getSettings();
    return { student: student.rows[0], lines, currency: settings.currency, school: { name: settings.school_name, address: settings.address, phone: settings.phone } };
  })
);

financeRouter.get(
  '/balances',
  allow(ROLES.finance, ROLES.leadership),
  handle(async (req) => {
    const params: any[] = [];
    let classFilter = '';
    if (str(req.query.class_id)) {
      params.push(req.query.class_id);
      classFilter = `AND s.class_id = $1`;
    }
    const minBalance = Number(req.query.min_balance ?? 1);
    const { rows } = await database.query(
      `SELECT * FROM (
         SELECT s.id, s.student_id, s.first_name, s.last_name, c.title AS class_name, s.guardian_name, s.guardian_phone,
                COALESCE((SELECT SUM(i.total) FROM invoices i WHERE i.student_id = s.id AND i.status = 'issued'), 0) AS billed,
                COALESCE((SELECT SUM(p.amount) FROM fee_payments p WHERE p.student_id = s.id AND p.status = 'completed'), 0) AS paid,
                (${BALANCE_SQL}) AS balance
         FROM students s LEFT JOIN classes c ON c.id = s.class_id
         WHERE s.status = 'active' ${classFilter}
       ) x WHERE balance >= ${Number.isFinite(minBalance) ? minBalance : 1}
       ORDER BY balance DESC;`,
      params
    );
    return { balances: rows };
  })
);

financeRouter.get(
  '/finance/summary',
  allow(ROLES.finance, ROLES.leadership),
  handle(async (req) => {
    const term = str(req.query.term_id) ? { id: req.query.term_id } : await currentTerm();
    const termId = term?.id ?? null;
    const totals = await database.query<any>(
      `SELECT
         COALESCE((SELECT SUM(total) FROM invoices WHERE status = 'issued' AND ($1::text IS NULL OR term_id = $1)), 0) AS billed,
         COALESCE((SELECT SUM(total) FROM invoices WHERE status = 'issued'), 0) AS billed_all,
         COALESCE((SELECT SUM(amount) FROM fee_payments WHERE status = 'completed'), 0) AS collected_all,
         COALESCE((SELECT SUM(amount) FROM fee_payments WHERE status = 'completed' AND paid_at >= date_trunc('month', CURRENT_DATE)), 0) AS collected_month,
         COALESCE((SELECT SUM(amount) FROM fee_payments WHERE status = 'completed' AND paid_at = CURRENT_DATE), 0) AS collected_today,
         COALESCE((SELECT SUM(amount) FROM expenses WHERE spent_on >= date_trunc('month', CURRENT_DATE)), 0) AS expenses_month;`,
      [termId]
    );
    const byMethod = await database.query(
      `SELECT method, SUM(amount) AS amount, COUNT(*) AS count FROM fee_payments
       WHERE status = 'completed' AND paid_at >= CURRENT_DATE - INTERVAL '90 days' GROUP BY method ORDER BY amount DESC;`
    );
    const monthly = await database.query(
      `SELECT to_char(date_trunc('month', paid_at), 'YYYY-MM') AS month, SUM(amount) AS amount
       FROM fee_payments WHERE status = 'completed' AND paid_at >= date_trunc('month', CURRENT_DATE) - INTERVAL '11 months'
       GROUP BY 1 ORDER BY 1;`
    );
    const byClass = await database.query(
      `SELECT c.id, c.title AS class_name,
              COALESCE(SUM(b.billed), 0) AS billed, COALESCE(SUM(b.paid), 0) AS paid
       FROM classes c
       LEFT JOIN (
         SELECT s.class_id,
                COALESCE((SELECT SUM(i.total) FROM invoices i WHERE i.student_id = s.id AND i.status = 'issued'), 0) AS billed,
                COALESCE((SELECT SUM(p.amount) FROM fee_payments p WHERE p.student_id = s.id AND p.status = 'completed'), 0) AS paid
         FROM students s WHERE s.status = 'active'
       ) b ON b.class_id = c.id
       WHERE c.is_active GROUP BY c.id, c.title ORDER BY c.title;`
    );
    const t = totals.rows[0];
    const outstanding = money(Number(t.billed_all) - Number(t.collected_all));
    const settings = await getSettings();
    return {
      currency: settings.currency,
      term_id: termId,
      billed_term: money(t.billed),
      billed_all: money(t.billed_all),
      collected_all: money(t.collected_all),
      collected_month: money(t.collected_month),
      collected_today: money(t.collected_today),
      expenses_month: money(t.expenses_month),
      outstanding,
      collection_rate: Number(t.billed_all) > 0 ? Math.round((Number(t.collected_all) / Number(t.billed_all)) * 1000) / 10 : null,
      by_method: byMethod.rows,
      monthly: monthly.rows,
      by_class: byClass.rows,
    };
  })
);

/* ================================================================== */
/* Expenses                                                             */
/* ================================================================== */

financeRouter.get(
  '/expenses',
  allow(ROLES.finance),
  handle(async () => {
    const { rows } = await database.query('SELECT * FROM expenses ORDER BY spent_on DESC, created_at DESC LIMIT 1000;');
    return { expenses: rows };
  })
);

financeRouter.post(
  '/expenses',
  allow(ROLES.finance),
  handle(async (req, res) => {
    const values = validate(req.body, {
      category: { type: 'string', required: true, max: 64 },
      description: { type: 'string', required: true, max: 255 },
      amount: { type: 'number', required: true, min: 1, max: 100_000_000 },
      spent_on: { type: 'date' },
      payee: { type: 'string', max: 255 },
      reference: { type: 'string', max: 128 },
    });
    const id = newId('exp');
    await database.query(
      `INSERT INTO expenses (id, category, description, amount, spent_on, payee, reference, recorded_by)
       VALUES ($1, $2, $3, $4, COALESCE($5::date, CURRENT_DATE), $6, $7, $8);`,
      [id, values.category, values.description, values.amount, values.spent_on, values.payee, values.reference, req.user.name]
    );
    await audit(req.user, 'EXPENSE_RECORDED', 'finance', id, { amount: values.amount, category: values.category });
    res.status(201);
    return { id };
  })
);

financeRouter.delete(
  '/expenses/:id',
  allow(['admin', 'super_admin', 'principal']),
  handle(async (req) => {
    await database.query('DELETE FROM expenses WHERE id = $1;', [req.params.id]);
    await audit(req.user, 'EXPENSE_DELETED', 'finance', String(req.params.id));
    return { success: true };
  })
);

/* ================================================================== */
/* M-Pesa (STK push)                                                    */
/* ================================================================== */

financeRouter.post(
  '/payments/mpesa/stk',
  allow(['parent', ...ROLES.finance]),
  handle(async (req) => {
    const values = validate(req.body, {
      student_id: { type: 'id', required: true, label: 'student' },
      phone: { type: 'phone', required: true },
      amount: { type: 'number', required: true, min: 1, max: 250_000 },
    });
    await assertStudentAccess(req.user, values.student_id);
    const student = await database.query<any>('SELECT student_id FROM students WHERE id = $1;', [values.student_id]);
    if (!student.rows[0]) throw notFound('Student');
    const phone = formatKenyanPhoneNumber(values.phone);
    if (!/^254(7|1)\d{8}$/.test(phone)) throw badRequest('Enter a valid Safaricom number, e.g. 0712 345 678.');

    const appUrl = process.env.APP_URL || `${req.protocol}://${req.get('host')}`;
    const response = await initiateStkPush({
      phoneNumber: phone,
      amount: values.amount,
      // Daraja allows 12 characters; drop punctuation so admission numbers stay intact.
      accountReference: String(student.rows[0].student_id).replace(/[^A-Za-z0-9]/g, '').slice(-12),
      transactionDesc: 'School fees',
      callbackUrl: `${appUrl}/api/payments/mpesa/callback`,
    }).catch((error: Error) => {
      throw badRequest(error.message);
    });

    await database.query(
      `INSERT INTO payments (id, checkout_request_id, merchant_request_id, student_id, parent_id, parent_phone, amount, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'PENDING');`,
      [newId('stk'), response.CheckoutRequestID, response.MerchantRequestID, values.student_id, req.user.id, phone, Math.round(values.amount)]
    );
    await database.query(
      `INSERT INTO public.payment_routes (checkout_request_id, school_id) VALUES ($1, $2) ON CONFLICT DO NOTHING;`,
      [response.CheckoutRequestID, req.user.school_id]
    );
    await audit(req.user, 'MPESA_STK_SENT', 'finance', response.CheckoutRequestID, { amount: values.amount, student_id: values.student_id });
    return {
      checkout_request_id: response.CheckoutRequestID,
      message: response.CustomerMessage,
      simulated: Boolean(response.simulated),
    };
  })
);

financeRouter.get(
  '/payments/mpesa/:checkoutId',
  handle(async (req) => {
    const { rows } = await database.query<any>(
      `SELECT p.status, p.result_desc, p.mpesa_receipt_number, p.amount, p.student_id, p.fee_payment_id
       FROM payments p WHERE p.checkout_request_id = $1;`,
      [req.params.checkoutId]
    );
    if (!rows[0]) throw notFound('Payment request');
    await assertStudentAccess(req.user, rows[0].student_id);
    return { payment: rows[0] };
  })
);

/** Settles an STK request. Never credits a student unless the request is known. */
async function settleStk(checkoutId: string, resultCode: number, resultDesc: string, meta: ReturnType<typeof extractCallbackMetadata>, raw: unknown) {
  return database.transaction(async (tx) => {
    const { rows } = await tx.query<any>('SELECT * FROM payments WHERE checkout_request_id = $1 FOR UPDATE;', [checkoutId]);
    const pending = rows[0];
    if (!pending) return { ignored: 'unknown checkout request' };
    if (pending.status !== 'PENDING') return { ignored: 'already settled' };

    if (resultCode !== 0) {
      await tx.query(
        `UPDATE payments SET status = $1, result_code = $2, result_desc = $3, raw_callback_payload = $4, updated_at = CURRENT_TIMESTAMP
         WHERE id = $5;`,
        [resultCode === 1032 ? 'CANCELLED' : 'FAILED', resultCode, resultDesc, JSON.stringify(raw), pending.id]
      );
      return { status: 'failed' };
    }

    const amount = meta.amount ?? Number(pending.amount);
    const receipt = await recordPayment(tx, { name: 'M-Pesa' }, {
      student_id: pending.student_id,
      amount,
      method: 'mpesa',
      reference: meta.mpesaReceiptNumber || checkoutId,
      payer_name: meta.phoneNumber || pending.parent_phone,
      notes: 'M-Pesa STK push',
    });
    await tx.query(
      `UPDATE payments SET status = 'COMPLETED', result_code = 0, result_desc = $1, mpesa_receipt_number = $2,
         transaction_date = $3, raw_callback_payload = $4, fee_payment_id = $5, updated_at = CURRENT_TIMESTAMP WHERE id = $6;`,
      [resultDesc, meta.mpesaReceiptNumber || null, meta.transactionDate || null, JSON.stringify(raw), receipt.id, pending.id]
    );
    return { status: 'completed', receipt: receipt.receipt_no };
  });
}

/** Public Safaricom webhook. Routed to the right school via payment_routes. */
export async function mpesaCallback(req: Request, res: Response) {
  const callback = req.body?.Body?.stkCallback;
  // Always acknowledge so Safaricom does not retry indefinitely; log what we could not process.
  if (!callback?.CheckoutRequestID) return res.json({ ResultCode: 0, ResultDesc: 'Accepted' });
  try {
    const route = await database.query<any>(
      `SELECT s.schema_name FROM public.payment_routes r JOIN public.schools s ON s.id = r.school_id
       WHERE r.checkout_request_id = $1;`,
      [callback.CheckoutRequestID]
    );
    if (!route.rows[0]) {
      console.warn('[M-Pesa] Callback for unknown checkout request', callback.CheckoutRequestID);
      return res.json({ ResultCode: 0, ResultDesc: 'Accepted' });
    }
    const meta = extractCallbackMetadata(callback.CallbackMetadata?.Item);
    const result = await withDatabaseSchema(route.rows[0].schema_name, () =>
      settleStk(callback.CheckoutRequestID, Number(callback.ResultCode), String(callback.ResultDesc || ''), meta, req.body)
    );
    console.log('[M-Pesa] Callback processed', callback.CheckoutRequestID, result);
  } catch (error) {
    console.error('[M-Pesa] Callback processing failed', error);
  }
  return res.json({ ResultCode: 0, ResultDesc: 'Accepted' });
}

/** Development helper: completes a simulated STK push (disabled in production). */
financeRouter.post(
  '/payments/mpesa/:checkoutId/simulate',
  handle(async (req) => {
    if (process.env.NODE_ENV === 'production' || process.env.MPESA_CONSUMER_KEY) throw notFound('Route');
    const checkoutId = String(req.params.checkoutId);
    const { rows } = await database.query<any>('SELECT * FROM payments WHERE checkout_request_id = $1;', [checkoutId]);
    if (!rows[0]) throw notFound('Payment request');
    await assertStudentAccess(req.user, rows[0].student_id);
    const success = req.body?.success !== false;
    const result = await settleStk(
      checkoutId,
      success ? 0 : 1032,
      success ? 'The service request is processed successfully.' : 'Request cancelled by user',
      {
        amount: Number(rows[0].amount),
        mpesaReceiptNumber: `SIM${Date.now().toString(36).toUpperCase()}`,
        transactionDate: new Date().toISOString(),
        phoneNumber: rows[0].parent_phone,
      },
      { simulated: true }
    );
    return result;
  })
);
