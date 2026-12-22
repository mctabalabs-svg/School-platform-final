import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { database, isPreviewDemo, withDatabaseSchema } from './database.js';
import { demoEnabled } from './db.js';
import { publicBaseUrl } from './invitations.js';
import { emailHtml, notify } from './notify.js';
import { migrateTenantSchema, syncDepartments } from './schema.js';
import { assertPassword, createUserAccount, signToken } from './auth.js';
import {
  HttpError,
  SessionUser,
  audit,
  badRequest,
  handle,
  newId,
  nextNumber,
  notFound,
  saveSettings,
  validate,
} from './lib.js';

/* ------------------------------------------------------------------ */
/* Provisioning                                                         */
/* ------------------------------------------------------------------ */

export function slugify(value: string) {
  return value
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^\w\s-]/g, '')
    .trim()
    .replace(/[\s_-]+/g, '-')
    .slice(0, 60)
    .replace(/^-|-$/g, '');
}

async function uniqueSlug(base: string) {
  const root = slugify(base) || 'school';
  for (let i = 0; i < 50; i++) {
    const candidate = i === 0 ? root : `${root}-${i + 1}`;
    const { rows } = await database.query('SELECT 1 FROM public.schools WHERE slug = $1;', [candidate]);
    if (!rows.length) return candidate;
  }
  return `${root}-${randomUUID().slice(0, 6)}`;
}

const DEFAULT_SUBJECTS: Array<[string, string, string, string]> = [
  ['MAT', 'Mathematics', 'Mathematics', 'both'],
  ['ENG', 'English', 'Languages', 'both'],
  ['KIS', 'Kiswahili', 'Languages', 'both'],
  ['SCI', 'Integrated Science', 'Sciences', 'both'],
  ['SST', 'Social Studies', 'Humanities', 'both'],
  ['CRE', 'Religious Education', 'Humanities', 'both'],
  ['AGR', 'Agriculture & Nutrition', 'Applied Sciences', 'both'],
  ['PTS', 'Pre-Technical Studies', 'Technical', 'both'],
  ['CAS', 'Creative Arts & Sports', 'Creative Arts', 'both'],
  ['CMP', 'Computer Science', 'Technology', 'both'],
];

const DEFAULT_PERIODS: Array<[string, string, string, boolean]> = [
  ['Lesson 1', '08:00', '08:40', false],
  ['Lesson 2', '08:40', '09:20', false],
  ['Short break', '09:20', '09:30', true],
  ['Lesson 3', '09:30', '10:10', false],
  ['Lesson 4', '10:10', '10:50', false],
  ['Tea break', '10:50', '11:20', true],
  ['Lesson 5', '11:20', '12:00', false],
  ['Lesson 6', '12:00', '12:40', false],
  ['Lunch', '12:40', '14:00', true],
  ['Lesson 7', '14:00', '14:40', false],
  ['Lesson 8', '14:40', '15:20', false],
];

/** Fills a brand-new school schema with sensible defaults so it is usable immediately. */
async function seedNewSchool(details: {
  name: string;
  phone?: string | null;
  email: string;
  address?: string | null;
  website?: string | null;
  country?: string | null;
  curriculum?: string | null;
}) {
  const year = new Date().getFullYear();
  // The school's own contacts go on report cards and receipts — not the administrator's.
  await saveSettings({
    school_name: details.name,
    phone: details.phone || '',
    email: details.email,
    address: details.address || '',
    website: details.website || '',
    country: details.country || 'Kenya',
    curriculum: details.curriculum || 'CBC',
  });

  const yearId = newId('ay');
  await database.query(
    `INSERT INTO academic_years (id, name, start_date, end_date, is_current) VALUES ($1, $2, $3, $4, TRUE);`,
    [yearId, String(year), `${year}-01-06`, `${year}-11-28`]
  );
  const terms: Array<[string, string, string]> = [
    ['Term 1', `${year}-01-06`, `${year}-04-04`],
    ['Term 2', `${year}-04-28`, `${year}-08-01`],
    ['Term 3', `${year}-08-25`, `${year}-10-31`],
  ];
  const month = new Date().getMonth();
  const activeIndex = month < 4 ? 0 : month < 8 ? 1 : 2;
  for (const [i, [name, start, end]] of terms.entries()) {
    await database.query(
      `INSERT INTO terms (id, name, academic_year, academic_year_id, start_date, end_date, is_active)
       VALUES ($1, $2, $3, $4, $5, $6, $7);`,
      [newId('term'), `${name} ${year}`, String(year), yearId, start, end, i === activeIndex]
    );
  }

  for (const [code, name, department, type] of DEFAULT_SUBJECTS) {
    await database.query(
      `INSERT INTO subjects (id, code, name, department, curriculum_type) VALUES ($1, $2, $3, $4, $5);`,
      [newId('sub'), code, name, department, type]
    );
  }
  for (const [i, [name, start, end, isBreak]] of DEFAULT_PERIODS.entries()) {
    await database.query(
      `INSERT INTO timetable_periods (id, name, start_time, end_time, is_break, sort_order) VALUES ($1, $2, $3, $4, $5, $6);`,
      [newId('per'), name, start, end, isBreak, i]
    );
  }
}

export interface ProvisionInput {
  name: string;
  adminFirstName: string;
  adminLastName: string;
  adminEmail: string;
  adminPassword: string;
  phone?: string | null;
  country?: string | null;
  county?: string | null;
  schoolType?: string | null;
  curriculum?: string | null;
  studentEstimate?: number | null;
  registrantRole?: string | null;
  heardAbout?: string | null;
  source: 'self_service' | 'platform_admin';
  /** Official school details used for verification. */
  official?: {
    registration_number?: string | null;
    registration_pending?: boolean;
    knec_code?: string | null;
    ownership?: string | null;
    official_email?: string | null;
    official_phone?: string | null;
    physical_address?: string | null;
    sub_county?: string | null;
    website?: string | null;
    head_teacher_name?: string | null;
  };
}

export async function provisionSchool(input: ProvisionInput) {
  const email = input.adminEmail.toLowerCase();
  const taken = await database.query(
    `SELECT 1 FROM public.platform_admins WHERE LOWER(email) = $1
     UNION ALL SELECT 1 FROM public.user_directory WHERE email = $1 LIMIT 1;`,
    [email]
  );
  if (taken.rows.length) {
    throw new HttpError(409, 'That email address already has an account. Sign in instead, or use a different email.');
  }

  const schoolId = randomUUID();
  const schemaName = `school_${schoolId.replace(/-/g, '')}`;
  const slug = await uniqueSlug(input.name);
  const adminId = newId('usr');
  const trialEnds = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);

  await database.transaction(async (tx) => {
    await tx.query(`CREATE SCHEMA "${schemaName}";`);
    await tx.query(
      `INSERT INTO public.schools
        (id, name, admin_email, schema_name, status, slug, plan, trial_ends_at, country, county, phone,
         school_type, curriculum, student_estimate, contact_name, source, registrant_role, heard_about)
       VALUES ($1, $2, $3, $4, 'active', $5, 'trial', $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16);`,
      [
        schoolId,
        input.name,
        email,
        schemaName,
        slug,
        trialEnds.toISOString(),
        input.country || 'Kenya',
        input.county || null,
        input.phone || null,
        input.schoolType || null,
        input.curriculum || 'CBC',
        input.studentEstimate || null,
        `${input.adminFirstName} ${input.adminLastName}`,
        input.source,
        input.registrantRole || null,
        input.heardAbout || null,
      ]
    );
    // Official identity. Self-registered schools wait for verification; schools provisioned by
    // the platform team are verified by them at creation.
    const o = input.official || {};
    await tx.query(
      `UPDATE public.schools SET registration_number = $1, registration_pending = $2, knec_code = $3, ownership = $4,
         official_email = $5, official_phone = $6, physical_address = $7, sub_county = $8, website = $9,
         head_teacher_name = $10, verification_status = $11, verified_at = $12, verified_by = $13
       WHERE id = $14;`,
      [
        o.registration_number || null,
        Boolean(o.registration_pending),
        o.knec_code || null,
        o.ownership || null,
        o.official_email || null,
        o.official_phone || null,
        o.physical_address || null,
        o.sub_county || null,
        o.website || null,
        o.head_teacher_name || null,
        input.source === 'self_service' ? 'pending' : 'verified',
        input.source === 'self_service' ? null : new Date().toISOString(),
        input.source === 'self_service' ? null : 'Platform team',
        schoolId,
      ]
    );
    await withDatabaseSchema(schemaName, async () => {
      await migrateTenantSchema();
      await seedNewSchool({
        name: input.name,
        phone: input.official?.official_phone || input.phone,
        email: input.official?.official_email || email,
        address: input.official?.physical_address,
        website: input.official?.website,
        country: input.country,
        curriculum: input.curriculum,
      });
      await syncDepartments();
      await createUserAccount(database, {
        id: adminId,
        schoolId,
        email,
        password: input.adminPassword,
        firstName: input.adminFirstName,
        lastName: input.adminLastName,
        role: 'admin',
        phone: input.phone,
      });
      await audit(
        { name: `${input.adminFirstName} ${input.adminLastName}`, email },
        'SCHOOL_CREATED',
        'school',
        schoolId,
        { source: input.source }
      );
    });
  });

  const user: SessionUser = {
    id: adminId,
    school_id: schoolId,
    role: 'admin',
    profile_id: adminId,
    name: `${input.adminFirstName} ${input.adminLastName}`,
    email,
    school_name: input.name,
  };
  return { schoolId, slug, schemaName, user };
}

/* ------------------------------------------------------------------ */
/* Public routes                                                        */
/* ------------------------------------------------------------------ */

const signupLimit = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: Number(process.env.SIGNUP_RATE_LIMIT || 10),
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Too many sign-ups from this network. Please try again later.' },
});

const publicFormLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Too many submissions. Please wait a few minutes and try again.' },
});

export const publicRouter = Router();

/** What the marketing site and login page may show. */
publicRouter.get(
  '/config',
  handle(async () => ({
    demo: demoEnabled(),
    preview: isPreviewDemo,
    signup: signupOpen(),
  }))
);

const signupOpen = () => process.env.DISABLE_SIGNUP !== 'true' && !isPreviewDemo;

publicRouter.post(
  '/signup',
  signupLimit,
  handle(async (req, res) => {
    if (isPreviewDemo) {
      throw new HttpError(503, 'This is a demo preview, so new schools can’t be created yet. Explore the live demo, or book a walkthrough and we’ll set you up.');
    }
    if (!signupOpen()) throw new HttpError(403, 'Self-service sign-up is closed. Please contact us for access.');
    const values = validate(req.body, {
      school_name: { type: 'string', required: true, max: 200, label: 'school name' },
      first_name: { type: 'string', required: true, max: 128, label: 'first name' },
      last_name: { type: 'string', required: true, max: 128, label: 'last name' },
      email: { type: 'email', required: true },
      phone: { type: 'phone', required: true },
      country: { type: 'string', max: 64 },
      county: { type: 'string', max: 128 },
      school_type: { type: 'enum', values: ['pre_primary', 'primary', 'junior_secondary', 'secondary', 'mixed', 'college'] },
      curriculum: { type: 'enum', values: ['CBC', '8-4-4', 'IGCSE', 'IB', 'American', 'Other'] },
      student_estimate: { type: 'int', min: 1, max: 100000 },
      registrant_role: { type: 'enum', values: ['director', 'principal', 'deputy_principal', 'administrator', 'bursar', 'teacher', 'other'] },
      heard_about: { type: 'string', max: 64 },
      // Official school details (used to verify the school).
      ownership: { type: 'enum', required: true, values: ['public', 'private', 'faith_based', 'community', 'international'] },
      registration_number: { type: 'string', max: 64, label: 'registration number' },
      registration_pending: { type: 'boolean' },
      knec_code: { type: 'string', max: 32, label: 'KNEC centre code' },
      sub_county: { type: 'string', max: 128, label: 'sub-county' },
      physical_address: { type: 'text', required: true, max: 500, label: 'physical address' },
      official_email: { type: 'email', required: true, label: 'school email' },
      official_phone: { type: 'phone', required: true, label: 'school phone' },
      website: { type: 'string', max: 255 },
      head_teacher_name: { type: 'string', required: true, max: 255, label: 'head teacher’s name' },
    });
    if (!values.county) throw badRequest('County is required.', { fields: { county: 'County is required.' } });
    if (!values.registration_number && !values.registration_pending) {
      throw badRequest('Enter the Ministry of Education registration number, or tick that registration is in progress.', {
        fields: { registration_number: 'Enter the registration number, or tick that registration is in progress.' },
      });
    }
    const password = assertPassword(req.body?.password);
    if (req.body?.accept_terms !== true) throw badRequest('Please accept the Terms of Service and Privacy Policy to continue.');
    if (req.body?.authorised !== true) {
      throw badRequest('Please confirm you are authorised by the school to register it.', { fields: { authorised: 'Required.' } });
    }

    const result = await provisionSchool({
      registrantRole: values.registrant_role,
      heardAbout: values.heard_about,
      official: {
        registration_number: values.registration_number,
        registration_pending: Boolean(values.registration_pending) && !values.registration_number,
        knec_code: values.knec_code,
        ownership: values.ownership,
        official_email: values.official_email,
        official_phone: values.official_phone,
        physical_address: values.physical_address,
        sub_county: values.sub_county,
        website: values.website,
        head_teacher_name: values.head_teacher_name,
      },
      name: values.school_name,
      adminFirstName: values.first_name,
      adminLastName: values.last_name,
      adminEmail: values.email,
      adminPassword: password,
      phone: values.phone,
      country: values.country,
      county: values.county,
      schoolType: values.school_type,
      curriculum: values.curriculum,
      studentEstimate: values.student_estimate,
      source: 'self_service',
    });

    // Welcome email with the next steps (sent only if email delivery is configured).
    const appUrl = publicBaseUrl(req);
    await withDatabaseSchema(result.schemaName, () =>
      notify({
        name: result.user.name,
        email: result.user.email,
        subject: `Welcome — ${values.school_name} is ready`,
        text: `Your school workspace is ready. Sign in at ${appUrl}/login to finish setup: add classes, invite your staff with a link, and enrol learners — parents are invited automatically.`,
        html: emailHtml({
          heading: `${values.school_name} is ready`,
          paragraphs: [
            `Hi ${values.first_name}, welcome aboard.`,
            'We’ve set up your terms, subjects and bell schedule. Next: create your classes, invite your teachers and staff with a personal link, and enrol learners — their parents are invited to the portal automatically.',
            `Your free trial runs for 30 days. Your public admissions page is ${appUrl}/apply/${result.slug}.`,
          ],
          buttonLabel: 'Open your dashboard',
          buttonUrl: `${appUrl}/app`,
          footer: 'You’re receiving this because you created a school workspace.',
        }),
        actor: 'System',
      })
    ).catch((e) => console.error('[Signup] Welcome email failed', e));

    res.status(201);
    return { token: signToken(result.user), user: result.user, school: { id: result.schoolId, slug: result.slug } };
  })
);

publicRouter.post(
  '/leads',
  publicFormLimit,
  handle(async (req, res) => {
    if (isPreviewDemo) {
      // Would be lost: the preview has no persistent database.
      throw new HttpError(503, 'Online requests are paused on this demo preview. Please email us and we’ll arrange your walkthrough.');
    }
    const values = validate(req.body, {
      name: { type: 'string', required: true, max: 255 },
      email: { type: 'email', required: true },
      phone: { type: 'phone' },
      school_name: { type: 'string', max: 255, label: 'school name' },
      role: { type: 'string', max: 128 },
      student_estimate: { type: 'int', min: 1, max: 100000 },
      message: { type: 'text', max: 2000 },
    });
    await database.query(
      `INSERT INTO public.platform_leads (id, name, email, phone, school_name, role, student_estimate, message)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8);`,
      [newId('lead'), values.name, values.email, values.phone, values.school_name, values.role, values.student_estimate, values.message]
    );
    res.status(201);
    return { success: true };
  })
);

async function schoolBySlug(slug: string) {
  const { rows } = await database.query<any>(
    `SELECT id, name, slug, schema_name, status, logo_url, country, county, verification_status FROM public.schools WHERE slug = $1;`,
    [slug]
  );
  const school = rows[0];
  if (!school || school.status !== 'active') throw notFound('School');
  return school;
}

/** School landing info for the public admissions page. */
publicRouter.get(
  '/schools/:slug',
  handle(async (req) => {
    const school = await schoolBySlug(String(req.params.slug));
    const details = await withDatabaseSchema(school.schema_name, async () => {
      const settings = await database.query<{ key: string; value: string }>(
        `SELECT key, value FROM school_settings WHERE key IN ('motto','phone','email','address','website','logo_url','admissions_open');`
      );
      const grades = await database.query<{ grade: string }>(
        `SELECT DISTINCT grade FROM classes WHERE is_active = TRUE ORDER BY grade;`
      );
      const map: Record<string, any> = {};
      for (const row of settings.rows) {
        try {
          map[row.key] = JSON.parse(row.value);
        } catch {
          map[row.key] = row.value;
        }
      }
      return { ...map, grades: grades.rows.map((g) => g.grade) } as Record<string, any>;
    });
    return {
      school: {
        name: school.name,
        slug: school.slug,
        country: school.country,
        county: school.county,
        logo_url: details.logo_url || school.logo_url,
        motto: details.motto,
        phone: details.phone,
        email: details.email,
        address: details.address,
        website: details.website,
        // Online admissions open once the school has been verified.
        admissions_open: details.admissions_open !== false && school.verification_status === 'verified',
        verified: school.verification_status === 'verified',
        grades: details.grades,
      },
    };
  })
);

publicRouter.post(
  '/schools/:slug/applications',
  publicFormLimit,
  handle(async (req, res) => {
    const school = await schoolBySlug(String(req.params.slug));
    const values = validate(req.body, {
      first_name: { type: 'string', required: true, max: 128, label: 'first name' },
      last_name: { type: 'string', required: true, max: 128, label: 'last name' },
      date_of_birth: { type: 'date', label: 'date of birth' },
      gender: { type: 'enum', values: ['male', 'female', 'other'] },
      applying_for: { type: 'string', required: true, max: 64, label: 'grade applying for' },
      previous_school: { type: 'string', max: 255 },
      guardian_name: { type: 'string', required: true, max: 255, label: 'parent or guardian name' },
      guardian_phone: { type: 'phone', required: true, label: 'parent or guardian phone' },
      guardian_email: { type: 'email' },
      guardian_relationship: { type: 'string', max: 64 },
      notes: { type: 'text', max: 2000 },
    });

    if (school.verification_status !== 'verified') {
      throw badRequest('This school is not accepting online applications yet. Please contact the school directly.');
    }
    const applicationNo = await withDatabaseSchema(school.schema_name, async () => {
      const open = await database.query<{ value: string }>(`SELECT value FROM school_settings WHERE key = 'admissions_open';`);
      if (open.rows[0] && JSON.parse(open.rows[0].value) === false) {
        throw badRequest('This school is not accepting online applications right now.');
      }
      const number = await nextNumber('application', 'APP');
      await database.query(
        `INSERT INTO admission_applications
          (id, application_no, first_name, last_name, date_of_birth, gender, applying_for, previous_school,
           guardian_name, guardian_phone, guardian_email, guardian_relationship, notes, source)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,'online');`,
        [
          newId('app'),
          number,
          values.first_name,
          values.last_name,
          values.date_of_birth,
          values.gender,
          values.applying_for,
          values.previous_school,
          values.guardian_name,
          values.guardian_phone,
          values.guardian_email,
          values.guardian_relationship,
          values.notes,
        ]
      );
      return number;
    });
    res.status(201);
    return { success: true, application_no: applicationNo };
  })
);

/* ------------------------------------------------------------------ */
/* Platform admin routes                                                */
/* ------------------------------------------------------------------ */

export const platformRouter = Router();

platformRouter.get(
  '/overview',
  handle(async () => {
    const schools = await database.query<any>(`SELECT id, schema_name, status, plan, created_at FROM public.schools;`);
    let students = 0;
    let staff = 0;
    for (const school of schools.rows) {
      const counts = await withDatabaseSchema(school.schema_name, () =>
        database.query<any>(
          `SELECT (SELECT COUNT(*) FROM students WHERE status = 'active') AS students,
                  (SELECT COUNT(*) FROM teachers WHERE status = 'active') AS staff;`
        )
      ).catch(() => ({ rows: [{ students: 0, staff: 0 }] }));
      students += Number(counts.rows[0].students);
      staff += Number(counts.rows[0].staff);
    }
    const leads = await database.query<any>(`SELECT COUNT(*) AS n FROM public.platform_leads WHERE status = 'new';`);
    const byPlan: Record<string, number> = {};
    for (const s of schools.rows) byPlan[s.plan] = (byPlan[s.plan] || 0) + 1;
    const thirtyDaysAgo = Date.now() - 30 * 24 * 60 * 60 * 1000;
    return {
      schools: schools.rows.length,
      active_schools: schools.rows.filter((s) => s.status === 'active').length,
      new_schools_30d: schools.rows.filter((s) => new Date(s.created_at).getTime() > thirtyDaysAgo).length,
      students,
      staff,
      open_leads: Number(leads.rows[0].n),
      by_plan: byPlan,
    };
  })
);

platformRouter.get(
  '/schools',
  handle(async () => {
    const { rows } = await database.query<any>(
      `SELECT s.id, s.name, s.slug, s.admin_email, s.status, s.plan, s.trial_ends_at, s.country, s.county,
              s.phone, s.school_type, s.curriculum, s.student_estimate, s.contact_name, s.source, s.created_at,
              s.schema_name, s.verification_status, s.registration_number, s.registration_pending, s.ownership
       FROM public.schools s ORDER BY (s.verification_status = 'pending') DESC, s.created_at DESC;`
    );
    const schools = [];
    for (const school of rows) {
      const counts = await withDatabaseSchema(school.schema_name, () =>
        database.query<any>(
          `SELECT (SELECT COUNT(*) FROM students WHERE status = 'active') AS students,
                  (SELECT COUNT(*) FROM teachers WHERE status = 'active') AS staff,
                  (SELECT COUNT(*) FROM users) AS users,
                  (SELECT MAX(last_login_at) FROM users) AS last_active;`
        )
      ).catch(() => ({ rows: [{ students: 0, staff: 0, users: 0, last_active: null }] }));
      const { schema_name: _hidden, ...publicFields } = school;
      schools.push({ ...publicFields, ...counts.rows[0] });
    }
    return { schools };
  })
);

platformRouter.post(
  '/schools',
  handle(async (req, res) => {
    const values = validate(req.body, {
      name: { type: 'string', required: true, max: 200, label: 'school name' },
      adminFirstName: { type: 'string', required: true, max: 128, label: 'admin first name' },
      adminLastName: { type: 'string', required: true, max: 128, label: 'admin last name' },
      adminEmail: { type: 'email', required: true },
      phone: { type: 'phone' },
      country: { type: 'string', max: 64 },
      curriculum: { type: 'string', max: 64 },
    });
    const password = assertPassword(req.body?.adminPassword, 'Initial admin password');
    const result = await provisionSchool({
      name: values.name,
      adminFirstName: values.adminFirstName,
      adminLastName: values.adminLastName,
      adminEmail: values.adminEmail,
      adminPassword: password,
      phone: values.phone,
      country: values.country,
      curriculum: values.curriculum,
      source: 'platform_admin',
    });
    res.status(201);
    return { success: true, school: { id: result.schoolId, slug: result.slug, name: values.name } };
  })
);

platformRouter.patch(
  '/schools/:id',
  handle(async (req) => {
    const values = validate(
      req.body,
      {
        status: { type: 'enum', values: ['active', 'suspended'] },
        plan: { type: 'enum', values: ['trial', 'starter', 'growth', 'enterprise'] },
        trial_ends_at: { type: 'date' },
        verification_status: { type: 'enum', values: ['pending', 'verified', 'rejected'] },
        verification_notes: { type: 'text', max: 2000 },
      },
      true
    );
    if (values.verification_status === 'rejected' && !values.verification_notes) {
      throw badRequest('Add a note explaining what the school needs to correct.');
    }
    if (values.verification_status) {
      (values as any).verified_at = values.verification_status === 'verified' ? new Date().toISOString() : null;
      (values as any).verified_by = values.verification_status === 'verified' ? req.user.name : null;
    }
    const keys = Object.keys(values);
    if (!keys.length) throw badRequest('Nothing to update.');
    const { rows } = await database.query(
      `UPDATE public.schools SET ${keys.map((k, i) => `${k} = $${i + 1}`).join(', ')}, updated_at = CURRENT_TIMESTAMP
       WHERE id = $${keys.length + 1} RETURNING id;`,
      [...keys.map((k) => values[k]), req.params.id]
    );
    if (!rows.length) throw notFound('School');
    if (values.verification_status && values.verification_status !== 'pending') {
      await notifyVerification(String(req.params.id), values.verification_status, values.verification_notes).catch((e) =>
        console.error('[Platform] Verification notice failed', e)
      );
    }
    return { success: true };
  })
);

/** Full details of one school, for verification and support. */
platformRouter.get(
  '/schools/:id',
  handle(async (req) => {
    const { rows } = await database.query<any>('SELECT * FROM public.schools WHERE id = $1;', [req.params.id]);
    const school = rows[0];
    if (!school) throw notFound('School');
    const details = await withDatabaseSchema(school.schema_name, async () => {
      const people = await database.query<any>(
        `SELECT first_name, last_name, email, phone, role, status, last_login_at, created_at FROM users
         WHERE role IN ('admin', 'super_admin', 'principal', 'deputy_principal', 'board') ORDER BY role, first_name;`
      );
      const counts = await database.query<any>(
        `SELECT (SELECT COUNT(*) FROM students WHERE status = 'active') AS students,
                (SELECT COUNT(*) FROM teachers WHERE status = 'active') AS staff,
                (SELECT COUNT(*) FROM classes WHERE is_active) AS classes,
                (SELECT COUNT(*) FROM users) AS accounts,
                (SELECT MAX(last_login_at) FROM users) AS last_active;`
      );
      return { leadership: people.rows, counts: counts.rows[0] };
    }).catch(() => ({ leadership: [], counts: {} }));
    const { schema_name: _hidden, ...publicFields } = school;
    return { school: publicFields, ...details };
  })
);

/** Tells a school's administrators the outcome of verification (email/SMS when configured). */
async function notifyVerification(schoolId: string, status: string, notes?: string | null) {
  const school = (await database.query<any>('SELECT name, schema_name, slug FROM public.schools WHERE id = $1;', [schoolId])).rows[0];
  if (!school) return;
  await withDatabaseSchema(school.schema_name, async () => {
    const admins = await database.query<any>(`SELECT first_name, last_name, email, phone FROM users WHERE role IN ('admin', 'super_admin') AND status = 'active';`);
    for (const a of admins.rows) {
      const verified = status === 'verified';
      const lines = verified
        ? [`Hi ${a.first_name},`, `${school.name} has been verified. Online admissions and bulk SMS/email are now available.`]
        : [`Hi ${a.first_name},`, `We couldn’t verify ${school.name} yet.`, notes || 'Please review your school details.', 'Update them in School profile and we’ll check again.'];
      await notify({
        name: `${a.first_name} ${a.last_name}`,
        email: a.email,
        phone: a.phone,
        subject: verified ? `${school.name} is verified` : `Action needed to verify ${school.name}`,
        text: lines.join('\n\n'),
        html: emailHtml({ heading: verified ? 'Your school is verified' : 'Verification needs attention', paragraphs: lines, footer: 'Schoolhouse verification team' }),
        sms: verified ? `${school.name} is now verified on Schoolhouse.` : `Schoolhouse: we need more details to verify ${school.name}. See School profile.`,
        actor: 'Platform team',
      });
    }
  });
}

platformRouter.get(
  '/leads',
  handle(async () => {
    const { rows } = await database.query(`SELECT * FROM public.platform_leads ORDER BY created_at DESC LIMIT 500;`);
    return { leads: rows };
  })
);

platformRouter.patch(
  '/leads/:id',
  handle(async (req) => {
    const values = validate(req.body, { status: { type: 'enum', required: true, values: ['new', 'contacted', 'won', 'lost'] } });
    await database.query(`UPDATE public.platform_leads SET status = $1 WHERE id = $2;`, [values.status, req.params.id]);
    return { success: true };
  })
);
