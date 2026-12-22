import bcrypt from 'bcryptjs';
import { randomUUID } from 'node:crypto';
import { database, isPreviewDemo, withDatabaseSchema } from './database.js';
import { migratePlatformSchema, migrateTenantSchema, syncDepartments } from './schema.js';
import { saveSettings } from './lib.js';

export const pglite = database;

export const DEMO_SCHOOL_ID = 'SCH-KEN-2026-001';

export const demoEnabled = () =>
  isPreviewDemo || (process.env.DEMO_SCHOOL ? process.env.DEMO_SCHOOL === 'true' : process.env.NODE_ENV !== 'production');

/**
 * Startup: platform tables, platform admin, every school's tenant schema, login directory.
 */
export async function initDatabase(): Promise<void> {
  await migratePlatformSchema();
  await bootstrapPlatformAdmin();

  // The original single-school install keeps its data in `public`. Register it as a tenant
  // if demo mode is on or if that data already exists.
  const legacy = await database.query<{ n: string }>(
    `SELECT COUNT(*) AS n FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'users';`
  );
  const hasLegacyUsers = Number(legacy.rows[0].n) > 0 && Number((await database.query<{ n: string }>('SELECT COUNT(*) AS n FROM public.users;')).rows[0].n) > 0;
  if (demoEnabled() || hasLegacyUsers) {
    await database.query(
      `INSERT INTO public.schools (id, name, admin_email, schema_name, status, slug, plan, country, curriculum, source, onboarding_completed)
       VALUES ($1, 'Greenfield Academy', 'admin@greenfield.edu', 'public', 'active', 'greenfield-academy', 'growth', 'Kenya', 'CBC', 'demo', TRUE)
       ON CONFLICT (id) DO UPDATE SET slug = COALESCE(public.schools.slug, EXCLUDED.slug);`,
      [DEMO_SCHOOL_ID]
    );
  }

  const schools = await database.query<{ id: string; schema_name: string }>('SELECT id, schema_name FROM public.schools;');
  for (const school of schools.rows) {
    await withDatabaseSchema(school.schema_name, async () => {
      await migrateTenantSchema();
      if (school.id === DEMO_SCHOOL_ID && demoEnabled()) {
        await seedDemoSchool();
        await syncDepartments();
        await ensureDemoExtras();
      }
      // Parents' logins take their phone number from the guardian record when missing.
      await database.query(
        `UPDATE users u SET phone = g.phone FROM guardians g
         WHERE g.user_id = u.id AND u.phone IS NULL AND g.phone IS NOT NULL;`
      );
      // Normalise phone numbers to +<country><number> so phone sign-in works (Kenyan local formats).
      await database.query(
        `UPDATE users SET phone = CASE
           WHEN regexp_replace(phone, '[^0-9]', '', 'g') ~ '^0[17][0-9]{8}$' THEN '+254' || substr(regexp_replace(phone, '[^0-9]', '', 'g'), 2)
           WHEN regexp_replace(phone, '[^0-9]', '', 'g') ~ '^[17][0-9]{8}$' THEN '+254' || regexp_replace(phone, '[^0-9]', '', 'g')
           WHEN regexp_replace(phone, '[^0-9]', '', 'g') ~ '^[0-9]{9,15}$' THEN '+' || regexp_replace(phone, '[^0-9]', '', 'g')
           ELSE phone END
         WHERE phone IS NOT NULL AND phone !~ '^\\+[0-9]{9,15}$';`
      );
      // Make sure every login in this school is reachable from the global directory, by email and phone.
      await database.query(
        `INSERT INTO public.user_directory (email, school_id, user_id)
         SELECT LOWER(email), $1, id FROM users WHERE email IS NOT NULL ON CONFLICT (email, school_id) DO NOTHING;`,
        [school.id]
      );
      await database.query(
        `INSERT INTO public.user_directory (email, school_id, user_id)
         SELECT 'tel:' || phone, $1, id FROM users WHERE phone ~ '^\\+[0-9]{9,15}$'
         ON CONFLICT (email, school_id) DO NOTHING;`,
        [school.id]
      );
    });
  }
}

/** Demo additions that are safe to apply to an already-seeded demo school. */
async function ensureDemoExtras() {
  await database.query(
    `UPDATE public.schools SET registration_number = 'MOE/PR/2014/0457', knec_code = '20401023', ownership = 'private',
       official_email = 'office@greenfield.edu', official_phone = '+254700123456', county = 'Nairobi', sub_county = 'Dagoretti North',
       physical_address = 'Off Ngong Road, P.O. Box 12345-00100, Nairobi', website = 'https://greenfield.edu',
       head_teacher_name = 'Jeremiah Thorne', school_type = 'junior_secondary', verification_status = 'verified',
       verified_at = COALESCE(verified_at, CURRENT_TIMESTAMP), verified_by = COALESCE(verified_by, 'Platform team')
     WHERE id = $1 AND registration_number IS NULL;`,
    [DEMO_SCHOOL_ID]
  );
  await database.query(
    `INSERT INTO users (id, school_id, email, password_hash, first_name, last_name, role, status, phone, job_title)
     VALUES ('usr-board-01', $1, 'board@greenfield.edu', $2, 'Margaret', 'Otieno', 'board', 'active', '+254722600700', 'Chair, Board of Management')
     ON CONFLICT (id) DO NOTHING;`,
    [DEMO_SCHOOL_ID, bcrypt.hashSync('Board@2026!', 10)]
  );

  // School leadership structure: principal, deputies, departments and other responsibilities.
  const staffCount = await database.query<{ n: string }>(`SELECT COUNT(*) AS n FROM teachers WHERE id = 'tch-05';`);
  if (Number(staffCount.rows[0].n) === 0) return; // demo staff not seeded (older database)
  await database.query(
    `INSERT INTO teachers (id, user_id, staff_id, first_name, last_name, gender, staff_type, job_title, department, email, phone, employment_type, date_joined, status, tsc_number)
     VALUES ('stf-principal', 'usr-admin-02', 'STF-000', 'Jeremiah', 'Thorne', 'male', 'teaching', 'Principal', 'Administration', 'principal@greenfield.edu', '+254 700 123 457', 'permanent', '2016-01-04', 'active', 'TSC-410221')
     ON CONFLICT (id) DO NOTHING;`
  );
  await database.query(
    `INSERT INTO users (id, school_id, email, password_hash, first_name, last_name, role, status, phone, job_title)
     VALUES ('usr-deputy-01', $1, 'deputy@greenfield.edu', $2, 'Joyce', 'Mutiso', 'deputy_principal', 'active', '+254715550001', 'Deputy Principal')
     ON CONFLICT (id) DO NOTHING;`,
    [DEMO_SCHOOL_ID, bcrypt.hashSync('Deputy@2026!', 10)]
  );
  await database.query(`UPDATE teachers SET user_id = 'usr-deputy-01', email = 'deputy@greenfield.edu', job_title = 'Deputy Principal' WHERE id = 'tch-05' AND user_id IS NULL;`);
  const positions: Array<[string, string]> = [
    ['stf-principal', 'principal'],
    ['tch-01', 'deputy_academics'],
    ['tch-05', 'deputy_administration'],
    ['tch-02', 'director_of_studies'],
    ['tch-08', 'exams_officer'],
    ['tch-03', 'guidance_counselling'],
    ['tch-04', 'senior_teacher'],
    ['tch-06', 'games_master'],
    ['tch-09', 'boarding_master'],
    ['stf-11', 'secretary'],
  ];
  for (const [staffId, position] of positions) {
    await database.query(
      `INSERT INTO staff_positions (id, staff_id, position, assigned_by) VALUES ($1, $2, $3, 'Demo setup')
       ON CONFLICT (staff_id, position) DO NOTHING;`,
      [`pos-${staffId}-${position}`, staffId, position]
    );
  }
  const heads: Array<[string, string]> = [
    ['Sciences', 'tch-01'],
    ['Mathematics', 'tch-02'],
    ['Languages', 'tch-04'],
    ['Humanities', 'tch-05'],
    ['Technical', 'tch-06'],
    ['Applied Sciences', 'tch-07'],
    ['Technology', 'tch-08'],
    ['Creative Arts', 'tch-09'],
  ];
  for (const [name, head] of heads) {
    await database.query(`UPDATE departments SET head_staff_id = $1 WHERE name = $2 AND head_staff_id IS NULL;`, [head, name]);
  }
}

async function bootstrapPlatformAdmin() {
  const email = process.env.PLATFORM_ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.PLATFORM_ADMIN_PASSWORD;
  if (!email && !password) return;
  if (!email || !password || password.length < 16 || Buffer.byteLength(password, 'utf8') > 72) {
    throw new Error('Set PLATFORM_ADMIN_EMAIL and a PLATFORM_ADMIN_PASSWORD that is at least 16 characters and no more than 72 bytes.');
  }
  const passwordHash = await bcrypt.hash(password, 12);
  await database.query(
    `INSERT INTO public.platform_admins (id, email, password_hash, first_name, last_name)
     VALUES ($1, $2, $3, $4, $5) ON CONFLICT (email) DO NOTHING;`,
    [
      `platform-${randomUUID()}`,
      email,
      passwordHash,
      process.env.PLATFORM_ADMIN_FIRST_NAME?.trim() || 'Platform',
      process.env.PLATFORM_ADMIN_LAST_NAME?.trim() || 'Administrator',
    ]
  );
}

/* ================================================================== */
/* Demo school                                                          */
/* ================================================================== */

/** Deterministic pseudo-random generator so the demo looks the same every time. */
function rng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
}

const FIRST_GIRLS = ['Amani', 'Wanjiru', 'Achieng', 'Nekesa', 'Faith', 'Mercy', 'Joy', 'Grace', 'Imani', 'Zawadi', 'Neema', 'Akinyi', 'Chebet', 'Njeri', 'Halima', 'Sophia', 'Lulu', 'Esther', 'Precious', 'Abigail'];
const FIRST_BOYS = ['Brian', 'Kevin', 'Otieno', 'Kipchoge', 'Baraka', 'Juma', 'Daniel', 'Ian', 'Collins', 'Mwangi', 'Tevin', 'Hassan', 'Elijah', 'Ryan', 'Samuel', 'Alexander', 'Victor', 'Felix', 'Dennis', 'Liam'];
const SURNAMES = ['Kamau', 'Odhiambo', 'Wambui', 'Mutua', 'Chepkoech', 'Omondi', 'Kariuki', 'Njoroge', 'Wekesa', 'Achieng', 'Kiprotich', 'Mwende', 'Otieno', 'Ndungu', 'Barasa', 'Mohamed', 'Kilonzo', 'Nyambura', 'Makori', 'Chege'];

async function insertMany(table: string, columns: string[], rows: any[][]) {
  for (let i = 0; i < rows.length; i += 200) {
    const chunk = rows.slice(i, i + 200);
    const params: any[] = [];
    const values = chunk.map((row) => `(${row.map((v) => (params.push(v), `$${params.length}`)).join(', ')})`);
    await database.query(`INSERT INTO ${table} (${columns.join(', ')}) VALUES ${values.join(', ')} ON CONFLICT DO NOTHING;`, params);
  }
}

const iso = (d: Date) => d.toISOString().slice(0, 10);

/** Recent school days (Mon–Fri), most recent last. */
function schoolDays(count: number) {
  const days: string[] = [];
  const d = new Date();
  d.setDate(d.getDate() - 1);
  while (days.length < count) {
    const w = d.getDay();
    if (w !== 0 && w !== 6) days.unshift(iso(d));
    d.setDate(d.getDate() - 1);
  }
  return days;
}

async function seedDemoSchool() {
  const existing = await database.query<{ n: string }>('SELECT COUNT(*) AS n FROM students;');
  if (Number(existing.rows[0].n) > 0) return;

  console.log('[Seed] Creating the Greenfield Academy demo school…');
  const random = rng(20260115);
  const pick = <T,>(list: T[]) => list[Math.floor(random() * list.length)];
  const year = new Date().getFullYear();

  await saveSettings({
    school_name: 'Greenfield Academy',
    motto: 'Learn · Excel · Grow',
    address: 'Off Ngong Road, P.O. Box 12345-00100, Nairobi',
    phone: '+254 700 123 456',
    email: 'office@greenfield.edu',
    website: 'https://greenfield.edu',
    curriculum: 'CBC',
    currency: 'KES',
    mpesa_paybill: '522522 · Account: admission number',
    bank_details: 'KCB Bank, Account 1234567890, Branch: Kilimani',
    admissions_open: true,
  });

  /* ---------- calendar ---------- */
  await database.query(
    `INSERT INTO academic_years (id, name, start_date, end_date, is_current) VALUES ('ay-demo', $1, $2, $3, TRUE);`,
    [String(year), `${year}-01-06`, `${year}-11-28`]
  );
  const month = new Date().getMonth();
  const terms: Array<[string, string, string, string]> = [
    ['term-1', `Term 1 ${year}`, `${year}-01-06`, `${year}-04-04`],
    ['term-2', `Term 2 ${year}`, `${year}-04-28`, `${year}-08-01`],
    ['term-3', `Term 3 ${year}`, `${year}-08-25`, `${year}-11-28`],
  ];
  const activeTerm = terms[month < 4 ? 0 : month < 8 ? 1 : 2][0];
  for (const [id, name, start, end] of terms) {
    await database.query(
      `INSERT INTO terms (id, name, academic_year, academic_year_id, start_date, end_date, is_active) VALUES ($1, $2, $3, 'ay-demo', $4, $5, $6);`,
      [id, name, String(year), start, end, id === activeTerm]
    );
  }

  /* ---------- subjects & periods ---------- */
  const subjects: Array<[string, string, string, string]> = [
    ['sub-mat', 'MAT', 'Mathematics', 'Mathematics'],
    ['sub-eng', 'ENG', 'English', 'Languages'],
    ['sub-kis', 'KIS', 'Kiswahili', 'Languages'],
    ['sub-sci', 'SCI', 'Integrated Science', 'Sciences'],
    ['sub-sst', 'SST', 'Social Studies', 'Humanities'],
    ['sub-pts', 'PTS', 'Pre-Technical Studies', 'Technical'],
    ['sub-agr', 'AGR', 'Agriculture & Nutrition', 'Applied Sciences'],
    ['sub-cre', 'CRE', 'Religious Education', 'Humanities'],
    ['sub-cas', 'CAS', 'Creative Arts & Sports', 'Creative Arts'],
    ['sub-cmp', 'CMP', 'Computer Science', 'Technology'],
  ];
  await insertMany('subjects', ['id', 'code', 'name', 'department', 'curriculum_type'], subjects.map((s) => [...s, 'both']));

  const periods: Array<[string, string, string, boolean]> = [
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
  await insertMany(
    'timetable_periods',
    ['id', 'name', 'start_time', 'end_time', 'is_break', 'sort_order'],
    periods.map((p, i) => [`per-${i + 1}`, ...p, i])
  );

  /* ---------- users & staff ---------- */
  const hash = (p: string) => bcrypt.hashSync(p, 10);
  const adminPass = hash('Admin@2026!');
  const teacherPass = hash('Teacher@2026!');
  const parentPass = hash('Parent@2026!');
  const studentPass = hash('Student@2026!');
  const financePass = hash('Finance@2026!');

  const users: any[][] = [
    ['usr-admin-01', 'admin@greenfield.edu', adminPass, 'Arthur', 'Pendelton', 'admin'],
    ['usr-admin-02', 'principal@greenfield.edu', adminPass, 'Jeremiah', 'Thorne', 'principal'],
    ['usr-teacher-01', 'e.vance@greenfield.edu', teacherPass, 'Eleanor', 'Vance', 'teacher'],
    ['usr-teacher-02', 'm.thorne@greenfield.edu', teacherPass, 'Marcus', 'Thorne', 'teacher'],
    ['usr-bursar-01', 'bursar@greenfield.edu', financePass, 'Ruth', 'Wairimu', 'accountant'],
    ['usr-parent-01', 'carlos.martinez@gmail.com', parentPass, 'Carlos', 'Martinez', 'parent'],
    ['usr-parent-02', 'li.chen@outlook.com', parentPass, 'Li Wei', 'Chen', 'parent'],
    ['usr-student-01', 's.martinez@greenfield.edu', studentPass, 'Sophia', 'Martinez', 'student'],
    ['usr-student-02', 'a.chen@greenfield.edu', studentPass, 'Alexander', 'Chen', 'student'],
  ];
  await insertMany(
    'users',
    ['id', 'school_id', 'email', 'password_hash', 'first_name', 'last_name', 'role', 'status'],
    users.map((u) => [u[0], DEMO_SCHOOL_ID, u[1], u[2], u[3], u[4], u[5], 'active'])
  );

  const staff: Array<[string, string | null, string, string, string, string, string, string, string]> = [
    // id, user_id, staff no, first, last, gender, type, job title, department
    ['tch-01', 'usr-teacher-01', 'STF-001', 'Eleanor', 'Vance', 'female', 'teaching', 'Head of Sciences', 'Sciences'],
    ['tch-02', 'usr-teacher-02', 'STF-002', 'Marcus', 'Thorne', 'male', 'teaching', 'Teacher', 'Mathematics'],
    ['tch-03', null, 'STF-003', 'Esther', 'Njoki', 'female', 'teaching', 'Teacher', 'Languages'],
    ['tch-04', null, 'STF-004', 'Peter', 'Ouma', 'male', 'teaching', 'Teacher', 'Languages'],
    ['tch-05', null, 'STF-005', 'Joyce', 'Mutiso', 'female', 'teaching', 'Teacher', 'Humanities'],
    ['tch-06', null, 'STF-006', 'Samuel', 'Kibet', 'male', 'teaching', 'Teacher', 'Technical'],
    ['tch-07', null, 'STF-007', 'Agnes', 'Wanjala', 'female', 'teaching', 'Teacher', 'Applied Sciences'],
    ['tch-08', null, 'STF-008', 'David', 'Mwangi', 'male', 'teaching', 'Teacher', 'Technology'],
    ['tch-09', null, 'STF-009', 'Lilian', 'Atieno', 'female', 'teaching', 'Teacher', 'Creative Arts'],
    ['stf-10', 'usr-bursar-01', 'STF-010', 'Ruth', 'Wairimu', 'female', 'non_teaching', 'Bursar', 'Finance'],
    ['stf-11', null, 'STF-011', 'Joseph', 'Kiplagat', 'male', 'non_teaching', 'Librarian', 'Library'],
    ['stf-12', null, 'STF-012', 'Nancy', 'Moraa', 'female', 'non_teaching', 'School Nurse', 'Health'],
    ['stf-13', null, 'STF-013', 'John', 'Mbugua', 'male', 'non_teaching', 'Driver', 'Transport'],
  ];
  await insertMany(
    'teachers',
    ['id', 'user_id', 'staff_id', 'first_name', 'last_name', 'gender', 'staff_type', 'job_title', 'department', 'email', 'phone', 'employment_type', 'date_joined', 'status', 'tsc_number', 'basic_salary'],
    staff.map((s, i) => [
      ...s,
      `${s[3].toLowerCase()}.${s[4].toLowerCase()}@greenfield.edu`,
      `+254 7${String(10 + i).padStart(2, '0')} ${String(100000 + i * 7919).slice(0, 3)} ${String(100 + i * 37).slice(0, 3)}`,
      i < 9 ? 'permanent' : 'contract',
      `${year - 1 - (i % 6)}-01-0${(i % 8) + 1}`,
      'active',
      s[6] === 'teaching' ? `TSC-${540000 + i * 131}` : null,
      s[6] === 'teaching' ? 68000 + i * 2500 : 42000 + i * 1000,
    ])
  );
  // Match staff logins to the demo users' emails.
  await database.query(`UPDATE teachers t SET email = u.email FROM users u WHERE t.user_id = u.id;`);

  /* ---------- classes ---------- */
  const classes: Array<[string, string, string, string, string, string]> = [
    ['cls-7e', 'G7-EAST', 'Grade 7 East', 'Grade 7', 'East', 'tch-01'],
    ['cls-7w', 'G7-WEST', 'Grade 7 West', 'Grade 7', 'West', 'tch-03'],
    ['cls-8e', 'G8-EAST', 'Grade 8 East', 'Grade 8', 'East', 'tch-02'],
    ['cls-8w', 'G8-WEST', 'Grade 8 West', 'Grade 8', 'West', 'tch-05'],
    ['cls-9e', 'G9-EAST', 'Grade 9 East', 'Grade 9', 'East', 'tch-04'],
    ['cls-9w', 'G9-WEST', 'Grade 9 West', 'Grade 9', 'West', 'tch-06'],
  ];
  await insertMany(
    'classes',
    ['id', 'code', 'title', 'grade', 'stream', 'class_teacher_id', 'room', 'capacity'],
    classes.map((c, i) => [...c, `Room ${101 + i}`, 40])
  );

  // Teaching assignments: specialist teachers across all classes.
  const subjectTeacher: Record<string, string> = {
    'sub-mat': 'tch-02', 'sub-eng': 'tch-04', 'sub-kis': 'tch-03', 'sub-sci': 'tch-01', 'sub-sst': 'tch-05',
    'sub-pts': 'tch-06', 'sub-agr': 'tch-07', 'sub-cre': 'tch-05', 'sub-cas': 'tch-09', 'sub-cmp': 'tch-08',
  };
  const assignments: any[][] = [];
  for (const [classId] of classes) {
    for (const [subjectId] of subjects) {
      assignments.push([`ta-${classId}-${subjectId}`, subjectTeacher[subjectId], classId, subjectId, String(year), activeTerm, true]);
    }
  }
  await insertMany('teacher_assignments', ['id', 'teacher_id', 'class_id', 'subject_id', 'academic_year', 'term_id', 'is_active'], assignments);

  // Timetable: rotate subjects through lesson periods, avoiding teacher clashes.
  const lessonPeriods = periods.map((p, i) => ({ id: `per-${i + 1}`, isBreak: p[3] })).filter((p) => !p.isBreak);
  const entries: any[][] = [];
  const busy = new Set<string>();
  for (const [ci, [classId]] of classes.entries()) {
    for (let day = 1; day <= 5; day++) {
      for (const [pi, period] of lessonPeriods.entries()) {
        for (let attempt = 0; attempt < subjects.length; attempt++) {
          const subject = subjects[(ci + day * 3 + pi + attempt) % subjects.length][0];
          const teacher = subjectTeacher[subject];
          const key = `${teacher}-${day}-${period.id}`;
          if (busy.has(key)) continue;
          busy.add(key);
          entries.push([`tte-${classId}-${day}-${period.id}`, classId, day, period.id, subject, teacher, null]);
          break;
        }
      }
    }
  }
  await insertMany('timetable_entries', ['id', 'class_id', 'day_of_week', 'period_id', 'subject_id', 'teacher_id', 'room'], entries);

  /* ---------- students & guardians ---------- */
  const studentRows: any[][] = [];
  const guardianRows: any[][] = [];
  const links: any[][] = [];
  let admission = 1;

  // Named demo families first, so the demo parent/student logins have data.
  const named = [
    { id: 's-1', first: 'Sophia', last: 'Martinez', gender: 'female', cls: 'cls-8e', user: 'usr-student-01', guardian: 'gdn-01' },
    { id: 's-2', first: 'Alexander', last: 'Chen', gender: 'male', cls: 'cls-9e', user: 'usr-student-02', guardian: 'gdn-02' },
    { id: 's-3', first: 'Lucas', last: 'Martinez', gender: 'male', cls: 'cls-7w', user: null, guardian: 'gdn-01' },
  ];
  guardianRows.push(
    ['gdn-01', 'Carlos', 'Martinez', '+254 708 374 149', 'carlos.martinez@gmail.com', 'ID-88991122', 'Civil Engineer', 'usr-parent-01'],
    ['gdn-02', 'Li Wei', 'Chen', '+254 712 345 678', 'li.chen@outlook.com', 'ID-44556677', 'Financial Analyst', 'usr-parent-02']
  );
  for (const n of named) {
    const grade = classes.find((c) => c[0] === n.cls)!;
    studentRows.push([
      n.id, `ADM-${year - 2}-${String(admission++).padStart(4, '0')}`, n.first, n.last, n.gender, n.cls, grade[3], grade[4],
      `${year - 13 - Number(grade[3].slice(-1)) + 7}-0${(admission % 9) + 1}-1${admission % 9}`, `${year - 2}-01-10`, 'active',
      n.user, n.gender === 'female' ? 'boarder' : 'day', `UPI${700000 + admission}`,
    ]);
    links.push([n.id, n.guardian, n.guardian === 'gdn-01' ? 'Father' : 'Mother', true]);
  }

  let g = 3;
  for (const [classId, , , grade, stream] of classes) {
    const size = 22 + Math.floor(random() * 6);
    for (let i = 0; i < size; i++) {
      const gender = random() < 0.5 ? 'female' : 'male';
      const first = pick(gender === 'female' ? FIRST_GIRLS : FIRST_BOYS);
      const last = pick(SURNAMES);
      const id = `s-${admission + 100}`;
      const gradeNo = Number(grade.slice(-1));
      studentRows.push([
        id, `ADM-${year - (gradeNo - 6)}-${String(admission++).padStart(4, '0')}`, first, last, gender, classId, grade, stream,
        `${year - gradeNo - 6}-${String(1 + Math.floor(random() * 12)).padStart(2, '0')}-${String(1 + Math.floor(random() * 27)).padStart(2, '0')}`,
        `${year - (gradeNo - 6)}-01-${String(6 + Math.floor(random() * 20)).padStart(2, '0')}`, 'active', null,
        random() < 0.3 ? 'boarder' : 'day', `UPI${700000 + admission}`,
      ]);
      const guardianId = `gdn-${String(g++).padStart(3, '0')}`;
      const parentFirst = pick(random() < 0.5 ? FIRST_GIRLS : FIRST_BOYS);
      guardianRows.push([
        guardianId, parentFirst, last, `+254 7${String(Math.floor(random() * 90) + 10)} ${String(Math.floor(random() * 900) + 100)} ${String(Math.floor(random() * 900) + 100)}`,
        random() < 0.6 ? `${parentFirst.toLowerCase()}.${last.toLowerCase()}${g}@example.com` : null, null, null, null,
      ]);
      links.push([id, guardianId, random() < 0.5 ? 'Mother' : 'Father', true]);
    }
  }
  await insertMany(
    'students',
    ['id', 'student_id', 'first_name', 'last_name', 'gender', 'class_id', 'grade', 'section', 'date_of_birth', 'admission_date', 'status', 'user_id', 'boarding_status', 'upi_number'],
    studentRows
  );
  await insertMany('guardians', ['id', 'first_name', 'last_name', 'phone', 'email', 'national_id', 'occupation', 'user_id'], guardianRows);
  await insertMany('student_guardians', ['student_id', 'guardian_id', 'relationship', 'is_primary'], links);
  await database.query(
    `UPDATE students s SET guardian_name = g.first_name || ' ' || g.last_name, guardian_phone = g.phone
     FROM student_guardians sg JOIN guardians g ON g.id = sg.guardian_id WHERE sg.student_id = s.id AND sg.is_primary;`
  );
  await database.query(`UPDATE students SET allergies = 'Peanuts', blood_group = 'O+' WHERE id = 's-1';`);

  const studentsByClass = new Map<string, string[]>();
  for (const row of studentRows) {
    const list = studentsByClass.get(row[5]) || [];
    list.push(row[0]);
    studentsByClass.set(row[5], list);
  }
  const ability = new Map(studentRows.map((r) => [r[0], 45 + random() * 45]));
  ability.set('s-1', 86);
  ability.set('s-2', 91);

  /* ---------- attendance (last 15 school days) ---------- */
  const attendanceRows: any[][] = [];
  for (const date of schoolDays(15)) {
    for (const [classId, ids] of studentsByClass) {
      for (const id of ids) {
        const r = random();
        const status = r < 0.9 ? 'present' : r < 0.95 ? 'late' : r < 0.985 ? 'absent' : 'excused';
        attendanceRows.push([`${classId}_${id}_${date}`, id, classId, activeTerm, date, status, null, 'Class teacher']);
      }
    }
  }
  await insertMany('attendance', ['id', 'student_id', 'class_id', 'term_id', 'date', 'status', 'remarks', 'recorded_by'], attendanceRows);

  /* ---------- assessments & results ---------- */
  const assessmentRows: any[][] = [];
  const resultRows: any[][] = [];
  const scale = [
    [80, 'A', 'EE'], [70, 'B', 'ME'], [55, 'C', 'ME'], [40, 'D', 'AE'], [0, 'E', 'BE'],
  ] as const;
  const band = (pct: number) => scale.find(([min]) => pct >= min)!;
  for (const [classId] of classes) {
    for (const [subjectId, , subjectName] of subjects.slice(0, 6)) {
      for (const [type, title, weight] of [['CAT', 'Opener CAT', 30], ['MIDTERM', 'Mid-term exam', 70]] as const) {
        const asmId = `asm-${classId}-${subjectId}-${type}`.toLowerCase();
        assessmentRows.push([asmId, `${subjectName} ${title}`, classId, subjectId, activeTerm, type, 'numeric', 100, weight, subjectTeacher[subjectId]]);
        for (const studentId of studentsByClass.get(classId) || []) {
          const pct = Math.max(12, Math.min(99, Math.round(ability.get(studentId)! + (random() - 0.5) * 24)));
          const [, letter, cbc] = band(pct);
          resultRows.push([`res_${asmId}_${studentId}`, asmId, studentId, classId, subjectId, activeTerm, 'numeric', pct, pct, letter, cbc, null]);
        }
      }
    }
    // A homework task with a due date for the student portal.
    assessmentRows.push([
      `asm-${classId}-hw-sci`, 'Science project: water filtration model', classId, 'sub-sci', activeTerm, 'HOMEWORK', 'numeric', 50, 0, 'tch-01',
    ]);
  }
  await insertMany(
    'assessments',
    ['id', 'title', 'class_id', 'subject_id', 'term_id', 'assessment_type', 'evaluation_system', 'max_score', 'weightage', 'created_by'],
    assessmentRows
  );
  await database.query(
    `UPDATE assessments SET due_date = $1, instructions = 'Build a simple water filter using sand, gravel and charcoal. Submit photos and a one-page report explaining each layer.'
     WHERE assessment_type = 'HOMEWORK';`,
    [iso(new Date(Date.now() + 7 * 86_400_000))]
  );
  await insertMany(
    'results',
    ['id', 'assessment_id', 'student_id', 'class_id', 'subject_id', 'term_id', 'evaluation_system', 'raw_score', 'percentage', 'grade_letter', 'cbc_rating', 'teacher_comment'],
    resultRows
  );

  /* ---------- finance ---------- */
  const feeItems: Array<[string, number]> = [['Tuition', 28000], ['Lunch programme', 9000], ['Activity & sports', 3500], ['ICT & library', 2500], ['Exam & assessment', 2000]];
  const structures: Array<[string, string, string | null]> = [
    ['fs-day', `Day scholar fees — ${terms.find((t) => t[0] === activeTerm)![1]}`, 'day'],
    ['fs-board', `Boarding fees — ${terms.find((t) => t[0] === activeTerm)![1]}`, 'boarder'],
  ];
  const termStart = terms.find((t) => t[0] === activeTerm)![2];
  const due = iso(new Date(new Date(termStart).getTime() + 30 * 86_400_000));
  for (const [id, name, boarding] of structures) {
    await database.query(
      `INSERT INTO fee_structures (id, name, term_id, boarding_status, due_date) VALUES ($1, $2, $3, $4, $5);`,
      [id, name, activeTerm, boarding, due]
    );
    const items = boarding === 'boarder' ? [...feeItems.filter(([n]) => n !== 'Lunch programme'), ['Boarding & meals', 32000] as [string, number]] : feeItems;
    await insertMany(
      'fee_structure_items',
      ['id', 'fee_structure_id', 'name', 'amount', 'is_optional', 'sort_order'],
      items.map(([n, a], i) => [`${id}-${i}`, id, n, a, false, i])
    );
  }
  const dayTotal = feeItems.reduce((s, [, a]) => s + a, 0);
  const boardTotal = dayTotal - 9000 + 32000;

  const invoiceRows: any[][] = [];
  const lineRows: any[][] = [];
  const paymentRows: any[][] = [];
  let inv = 1;
  let rct = 1;
  const methods = ['mpesa', 'mpesa', 'mpesa', 'bank', 'cash'];
  for (const s of studentRows) {
    const boarder = s[12] === 'boarder';
    const total = boarder ? boardTotal : dayTotal;
    const invoiceId = `inv-${s[0]}`;
    invoiceRows.push([invoiceId, `INV-${year}-${String(inv++).padStart(5, '0')}`, s[0], activeTerm, boarder ? 'fs-board' : 'fs-day', termStart, due, total, 'issued', 'Ruth Wairimu']);
    lineRows.push([`${invoiceId}-1`, invoiceId, 'Term fees', total]);
    const share = random();
    const paid = share < 0.15 ? 0 : share < 0.55 ? total : Math.round((total * (0.3 + random() * 0.6)) / 500) * 500;
    let remaining = paid;
    let instalment = 0;
    while (remaining > 0) {
      const amount = instalment === 0 && remaining > 15000 && random() < 0.5 ? Math.round(remaining / 2 / 500) * 500 : remaining;
      const method = pick(methods);
      // Spread payments across the recent weeks of term so dashboards show realistic activity.
      const windowStart = Math.max(new Date(termStart).getTime(), Date.now() - 80 * 86_400_000);
      const paidAt = iso(new Date(windowStart + random() * (Date.now() - windowStart)));
      paymentRows.push([
        `pay-${s[0]}-${instalment}`, `RCT-${year}-${String(rct++).padStart(5, '0')}`, s[0], invoiceId, amount, method,
        method === 'cash' ? null : `${method === 'mpesa' ? 'S' : 'BNK'}${Math.floor(random() * 1e9).toString(36).toUpperCase()}`,
        paidAt, null, 'completed', 'Ruth Wairimu',
      ]);
      remaining -= amount;
      instalment++;
    }
  }
  await insertMany('invoices', ['id', 'invoice_no', 'student_id', 'term_id', 'fee_structure_id', 'issue_date', 'due_date', 'total', 'status', 'created_by'], invoiceRows);
  await insertMany('invoice_lines', ['id', 'invoice_id', 'description', 'amount'], lineRows);
  await insertMany('fee_payments', ['id', 'receipt_no', 'student_id', 'invoice_id', 'amount', 'method', 'reference', 'paid_at', 'payer_name', 'status', 'received_by'], paymentRows);
  await insertMany('counters', ['key', 'value'], [['invoice', inv], ['receipt', rct], ['admission', admission + 10], ['staff', 20], ['application', 5]]);

  await insertMany(
    'expenses',
    ['id', 'category', 'description', 'amount', 'spent_on', 'payee', 'recorded_by'],
    [
      ['exp-1', 'Utilities', 'Electricity — Kenya Power', 48500, iso(new Date(Date.now() - 6 * 86_400_000)), 'Kenya Power', 'Ruth Wairimu'],
      ['exp-2', 'Food & kitchen', 'Weekly food supplies', 126000, iso(new Date(Date.now() - 4 * 86_400_000)), 'Fresh Farm Supplies', 'Ruth Wairimu'],
      ['exp-3', 'Maintenance', 'Classroom repainting (Grade 8 block)', 74000, iso(new Date(Date.now() - 12 * 86_400_000)), 'BuildRight Ltd', 'Ruth Wairimu'],
      ['exp-4', 'Transport', 'Bus fuel', 38000, iso(new Date(Date.now() - 2 * 86_400_000)), 'Total Energies', 'Ruth Wairimu'],
    ]
  );

  /* ---------- communication, calendar, operations ---------- */
  const inDays = (n: number) => iso(new Date(Date.now() + n * 86_400_000));
  await insertMany(
    'announcements',
    ['id', 'title', 'body', 'audience', 'priority', 'is_pinned', 'author'],
    [
      ['ann-1', 'Mid-term break dates', 'Mid-term break runs from Thursday to Sunday next week. Learners report back on Monday by 7:30 am. Boarders may be picked up from 2:00 pm on Wednesday.', 'all', 'important', true, 'Jeremiah Thorne'],
      ['ann-2', 'Grade 9 parents meeting', 'All Grade 9 parents are invited to a meeting on senior school pathways in the main hall. Tea will be served from 9:00 am.', 'parents', 'normal', false, 'Jeremiah Thorne'],
      ['ann-3', 'Staff briefing moved to Friday', 'This week’s staff briefing will take place on Friday at 7:15 am in the staffroom.', 'staff', 'normal', false, 'Arthur Pendelton'],
    ]
  );
  await insertMany(
    'events',
    ['id', 'title', 'description', 'category', 'start_date', 'end_date', 'location', 'audience', 'created_by'],
    [
      ['evt-1', 'Mid-term break', 'School closed for mid-term.', 'holiday', inDays(8), inDays(11), null, 'all', 'Principal'],
      ['evt-2', 'Grade 9 parents meeting', 'Senior school pathways briefing.', 'meeting', inDays(5), null, 'Main hall', 'parents', 'Principal'],
      ['evt-3', 'Inter-house athletics', 'Annual inter-house athletics championships.', 'sports', inDays(15), null, 'Sports field', 'all', 'Games department'],
      ['evt-4', 'End-of-term exams', 'End-of-term assessments for all grades.', 'exam', inDays(30), inDays(35), null, 'all', 'Academics'],
      ['evt-5', 'Science & innovation fair', 'Learners exhibit their science projects.', 'academic', inDays(20), null, 'Science block', 'all', 'Sciences'],
    ]
  );
  await insertMany(
    'library_books',
    ['id', 'isbn', 'title', 'author', 'category', 'shelf', 'copies_total'],
    [
      ['book-1', '9789966250001', 'Spotlight Mathematics Grade 8', 'Spotlight Publishers', 'Textbooks', 'A1', 40],
      ['book-2', '9789966250002', 'Integrated Science Learner’s Book 7', 'KLB', 'Textbooks', 'A2', 45],
      ['book-3', '9780141182803', 'Things Fall Apart', 'Chinua Achebe', 'Literature', 'C3', 8],
      ['book-4', '9789966460000', 'The River and the Source', 'Margaret Ogola', 'Literature', 'C3', 6],
      ['book-5', '9789966560000', 'Kamusi ya Kiswahili Sanifu', 'TUKI', 'Reference', 'R1', 10],
      ['book-6', '9780553296983', 'A Brief History of Time', 'Stephen Hawking', 'Science', 'S2', 3],
    ]
  );
  await insertMany(
    'library_loans',
    ['id', 'book_id', 'student_id', 'issued_on', 'due_on', 'issued_by'],
    [
      ['loan-1', 'book-3', 's-1', inDays(-10), inDays(4), 'Joseph Kiplagat'],
      ['loan-2', 'book-6', 's-2', inDays(-20), inDays(-6), 'Joseph Kiplagat'],
    ]
  );
  await insertMany(
    'transport_routes',
    ['id', 'name', 'vehicle_reg', 'vehicle_capacity', 'driver_name', 'driver_phone', 'stops', 'term_fee'],
    [
      ['trn-1', 'Route A — Karen', 'KDA 123A', 33, 'John Mbugua', '+254 722 111 222', 'Karen Shopping Centre, Hardy, Bomas', 12000],
      ['trn-2', 'Route B — Kilimani', 'KDB 456B', 29, 'John Mbugua', '+254 722 111 222', 'Yaya Centre, Adams Arcade, Prestige', 10500],
    ]
  );
  await database.query(`UPDATE students SET transport_route_id = 'trn-1', transport_stop = 'Hardy' WHERE id IN (SELECT id FROM students WHERE boarding_status = 'day' ORDER BY id LIMIT 18);`);
  await insertMany(
    'dormitories',
    ['id', 'name', 'gender', 'capacity', 'patron'],
    [
      ['dorm-1', 'Kilimanjaro House', 'female', 40, 'Esther Njoki'],
      ['dorm-2', 'Kenya House', 'male', 40, 'Samuel Kibet'],
    ]
  );
  await database.query(`UPDATE students SET dormitory_id = CASE WHEN gender = 'female' THEN 'dorm-1' ELSE 'dorm-2' END WHERE boarding_status = 'boarder';`);
  await insertMany(
    'admission_applications',
    ['id', 'application_no', 'first_name', 'last_name', 'gender', 'applying_for', 'previous_school', 'guardian_name', 'guardian_phone', 'guardian_email', 'source', 'status'],
    [
      ['app-1', `APP-${year}-00001`, 'Wanjiku', 'Maina', 'female', 'Grade 7', 'Kilimani Primary', 'Grace Maina', '+254 711 222 333', 'grace.maina@example.com', 'online', 'submitted'],
      ['app-2', `APP-${year}-00002`, 'Brian', 'Otieno', 'male', 'Grade 8', 'Riara Springs', 'Paul Otieno', '+254 722 333 444', null, 'office', 'interview'],
      ['app-3', `APP-${year}-00003`, 'Amina', 'Hassan', 'female', 'Grade 7', 'Aga Khan Primary', 'Fatuma Hassan', '+254 733 444 555', 'fatuma.h@example.com', 'online', 'accepted'],
      ['app-4', `APP-${year}-00004`, 'Kevin', 'Kiprono', 'male', 'Grade 9', 'Moi Educational Centre', 'Esther Kiprono', '+254 744 555 666', null, 'online', 'reviewing'],
    ]
  );
  await insertMany(
    'discipline_records',
    ['id', 'student_id', 'incident_date', 'category', 'severity', 'description', 'action_taken', 'parent_notified', 'reported_by'],
    [['dsc-1', 's-3', inDays(-3), 'Lateness', 'minor', 'Arrived 25 minutes late three days in a row.', 'Spoke with learner; note sent home.', true, 'Esther Njoki']]
  );
  await insertMany(
    'clinic_visits',
    ['id', 'student_id', 'visit_date', 'complaint', 'treatment', 'referred', 'sent_home', 'attended_by'],
    [['cln-1', 's-1', inDays(-5), 'Headache after games', 'Rest and water; recovered within the hour.', false, false, 'Nancy Moraa']]
  );

  console.log(`[Seed] Demo school ready: ${studentRows.length} students, ${staff.length} staff, ${classes.length} classes.`);
}
