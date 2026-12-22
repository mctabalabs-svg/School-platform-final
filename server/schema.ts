import { database } from './database.js';

const q = (sql: string) => database.query(sql);

/**
 * Platform-level tables. They live in the `public` schema and are shared by all schools.
 */
export async function migratePlatformSchema() {
  await q(`
    CREATE TABLE IF NOT EXISTS public.platform_admins (
      id VARCHAR(64) PRIMARY KEY,
      email VARCHAR(255) NOT NULL UNIQUE,
      password_hash VARCHAR(255) NOT NULL,
      first_name VARCHAR(128) NOT NULL,
      last_name VARCHAR(128) NOT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );`);

  await q(`
    CREATE TABLE IF NOT EXISTS public.schools (
      id VARCHAR(64) PRIMARY KEY,
      name VARCHAR(255) NOT NULL,
      admin_email VARCHAR(255) NOT NULL,
      schema_name VARCHAR(63) NOT NULL UNIQUE,
      status VARCHAR(32) NOT NULL DEFAULT 'active',
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );`);
  for (const column of [
    'slug VARCHAR(80)',
    "plan VARCHAR(32) NOT NULL DEFAULT 'trial'",
    'trial_ends_at TIMESTAMP',
    'country VARCHAR(64)',
    'county VARCHAR(128)',
    'phone VARCHAR(64)',
    'school_type VARCHAR(64)',
    'curriculum VARCHAR(64)',
    'student_estimate INT',
    'contact_name VARCHAR(255)',
    'logo_url TEXT',
    'source VARCHAR(32)',
    'onboarding_completed BOOLEAN NOT NULL DEFAULT FALSE',
    'registrant_role VARCHAR(64)',
    'heard_about VARCHAR(64)',
    // Official school identity, used to verify the school. It belongs to the school, not to
    // whichever administrator happens to manage the account.
    'registration_number VARCHAR(64)',
    'registration_pending BOOLEAN NOT NULL DEFAULT FALSE',
    'knec_code VARCHAR(32)',
    'ownership VARCHAR(32)',
    'official_email VARCHAR(255)',
    'official_phone VARCHAR(64)',
    'physical_address TEXT',
    'sub_county VARCHAR(128)',
    'website VARCHAR(255)',
    'head_teacher_name VARCHAR(255)',
    "verification_status VARCHAR(16) NOT NULL DEFAULT 'verified'",
    'verification_notes TEXT',
    'verified_at TIMESTAMP',
    'verified_by VARCHAR(255)',
    'updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP',
  ]) {
    await q(`ALTER TABLE public.schools ADD COLUMN IF NOT EXISTS ${column};`);
  }
  await q(`ALTER TABLE public.schools DROP CONSTRAINT IF EXISTS schools_status_check;`);
  await q(`ALTER TABLE public.schools ADD CONSTRAINT schools_status_check
           CHECK (status IN ('setup_pending', 'active', 'suspended'));`);
  await q(`CREATE UNIQUE INDEX IF NOT EXISTS schools_slug_unique ON public.schools (slug);`);
  await q(`ALTER TABLE public.schools DROP CONSTRAINT IF EXISTS schools_verification_check;`);
  await q(`ALTER TABLE public.schools ADD CONSTRAINT schools_verification_check
           CHECK (verification_status IN ('pending', 'verified', 'rejected'));`);

  // Legacy table kept so earlier provisioned admins can still be migrated into the directory.
  await q(`
    CREATE TABLE IF NOT EXISTS public.platform_school_admins (
      id VARCHAR(64) PRIMARY KEY,
      school_id VARCHAR(64) NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
      email VARCHAR(255) NOT NULL UNIQUE,
      password_hash VARCHAR(255) NOT NULL,
      first_name VARCHAR(128) NOT NULL,
      last_name VARCHAR(128) NOT NULL,
      status VARCHAR(32) NOT NULL DEFAULT 'setup_pending',
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );`);

  // Global login directory: which school(s) an email address can sign in to.
  await q(`
    CREATE TABLE IF NOT EXISTS public.user_directory (
      email VARCHAR(255) NOT NULL,
      school_id VARCHAR(64) NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
      user_id VARCHAR(64) NOT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (email, school_id)
    );`);

  // Demo / sales enquiries captured from the marketing site.
  await q(`
    CREATE TABLE IF NOT EXISTS public.platform_leads (
      id VARCHAR(64) PRIMARY KEY,
      name VARCHAR(255) NOT NULL,
      email VARCHAR(255) NOT NULL,
      phone VARCHAR(64),
      school_name VARCHAR(255),
      role VARCHAR(128),
      student_estimate INT,
      message TEXT,
      status VARCHAR(32) NOT NULL DEFAULT 'new',
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );`);

  // One-time links for accepting an invitation or resetting a password. Only a SHA-256 hash of
  // the token is stored, so a database leak does not expose usable links.
  await q(`
    CREATE TABLE IF NOT EXISTS public.invitations (
      token_hash VARCHAR(64) PRIMARY KEY,
      school_id VARCHAR(64) NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
      user_id VARCHAR(64) NOT NULL,
      purpose VARCHAR(16) NOT NULL CHECK (purpose IN ('invite', 'reset')),
      expires_at TIMESTAMP NOT NULL,
      used_at TIMESTAMP,
      created_by VARCHAR(255),
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );`);
  await q(`CREATE INDEX IF NOT EXISTS invitations_user_idx ON public.invitations (school_id, user_id);`);

  // Routes asynchronous M-Pesa callbacks to the school that initiated the payment.
  await q(`
    CREATE TABLE IF NOT EXISTS public.payment_routes (
      checkout_request_id VARCHAR(128) PRIMARY KEY,
      school_id VARCHAR(64) NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );`);
}

/**
 * Tenant tables. Runs with `search_path` set to one school's schema. Idempotent: safe to
 * run on every startup, and it upgrades schemas created by earlier versions.
 */
export async function migrateTenantSchema() {
  /* ---------------- settings & numbering ---------------- */
  await q(`
    CREATE TABLE IF NOT EXISTS school_settings (
      key VARCHAR(64) PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );`);
  await q(`
    CREATE TABLE IF NOT EXISTS counters (
      key VARCHAR(64) PRIMARY KEY,
      value INT NOT NULL DEFAULT 0
    );`);

  /* ---------------- academic structure ---------------- */
  await q(`
    CREATE TABLE IF NOT EXISTS academic_years (
      id VARCHAR(64) PRIMARY KEY,
      name VARCHAR(64) NOT NULL UNIQUE,
      start_date DATE,
      end_date DATE,
      is_current BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );`);

  await q(`
    CREATE TABLE IF NOT EXISTS terms (
      id VARCHAR(64) PRIMARY KEY,
      name VARCHAR(255) NOT NULL,
      academic_year VARCHAR(64) NOT NULL,
      is_active BOOLEAN DEFAULT TRUE,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );`);
  await q(`ALTER TABLE terms ADD COLUMN IF NOT EXISTS academic_year_id VARCHAR(64);`);
  await q(`ALTER TABLE terms ADD COLUMN IF NOT EXISTS start_date DATE;`);
  await q(`ALTER TABLE terms ADD COLUMN IF NOT EXISTS end_date DATE;`);

  await q(`
    CREATE TABLE IF NOT EXISTS classes (
      id VARCHAR(64) PRIMARY KEY,
      code VARCHAR(64) NOT NULL UNIQUE,
      title VARCHAR(255) NOT NULL,
      grade VARCHAR(64) NOT NULL,
      instructor VARCHAR(255),
      room VARCHAR(64),
      schedule VARCHAR(255),
      capacity INT DEFAULT 30,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );`);
  for (const column of ['instructor', 'room', 'schedule']) {
    await q(`ALTER TABLE classes ALTER COLUMN ${column} DROP NOT NULL;`);
  }
  await q(`ALTER TABLE classes ADD COLUMN IF NOT EXISTS stream VARCHAR(64);`);
  await q(`ALTER TABLE classes ADD COLUMN IF NOT EXISTS class_teacher_id VARCHAR(64);`);
  await q(`ALTER TABLE classes ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE;`);

  await q(`
    CREATE TABLE IF NOT EXISTS subjects (
      id VARCHAR(64) PRIMARY KEY,
      code VARCHAR(64) NOT NULL UNIQUE,
      name VARCHAR(255) NOT NULL,
      department VARCHAR(128) NOT NULL,
      curriculum_type VARCHAR(32) DEFAULT 'both' CHECK (curriculum_type IN ('numeric', 'cbc', 'both')),
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );`);
  await q(`ALTER TABLE subjects ADD COLUMN IF NOT EXISTS is_core BOOLEAN NOT NULL DEFAULT TRUE;`);

  /* ---------------- people ---------------- */
  await q(`
    CREATE TABLE IF NOT EXISTS users (
      id VARCHAR(64) PRIMARY KEY,
      school_id VARCHAR(64) NOT NULL,
      email VARCHAR(255) UNIQUE NOT NULL,
      password_hash VARCHAR(255) NOT NULL,
      first_name VARCHAR(128) NOT NULL,
      last_name VARCHAR(128) NOT NULL,
      role VARCHAR(64) NOT NULL,
      status VARCHAR(32) NOT NULL DEFAULT 'active',
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );`);
  await q(`ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;`);
  await q(`ALTER TABLE users ADD CONSTRAINT users_role_check CHECK (role IN (
    'admin','super_admin','principal','deputy_principal','teacher','accountant',
    'librarian','nurse','staff','board','parent','student'));`);
  await q(`ALTER TABLE users DROP CONSTRAINT IF EXISTS users_status_check;`);
  await q(`ALTER TABLE users ADD CONSTRAINT users_status_check
           CHECK (status IN ('active', 'suspended', 'pending', 'inactive'));`);
  await q(`ALTER TABLE users ADD COLUMN IF NOT EXISTS phone VARCHAR(64);`);
  await q(`ALTER TABLE users ADD COLUMN IF NOT EXISTS last_login_at TIMESTAMP;`);
  await q(`ALTER TABLE users ADD COLUMN IF NOT EXISTS must_change_password BOOLEAN NOT NULL DEFAULT FALSE;`);
  // Parents may sign in with a phone number only; email stays unique when present.
  await q(`ALTER TABLE users ALTER COLUMN email DROP NOT NULL;`);
  await q(`ALTER TABLE users ADD COLUMN IF NOT EXISTS invited_at TIMESTAMP;`);
  await q(`ALTER TABLE users ADD COLUMN IF NOT EXISTS invited_by VARCHAR(255);`);
  await q(`ALTER TABLE users ADD COLUMN IF NOT EXISTS job_title VARCHAR(128);`);

  // `teachers` doubles as the staff register (teaching and non-teaching staff).
  await q(`
    CREATE TABLE IF NOT EXISTS teachers (
      id VARCHAR(64) PRIMARY KEY,
      user_id VARCHAR(64) REFERENCES users(id) ON DELETE SET NULL,
      staff_id VARCHAR(64) UNIQUE NOT NULL,
      specialization VARCHAR(255),
      department VARCHAR(128),
      phone VARCHAR(64),
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );`);
  await q(`ALTER TABLE teachers ALTER COLUMN user_id DROP NOT NULL;`);
  for (const column of [
    'first_name VARCHAR(128)',
    'last_name VARCHAR(128)',
    'email VARCHAR(255)',
    'gender VARCHAR(16)',
    "staff_type VARCHAR(32) NOT NULL DEFAULT 'teaching'",
    'job_title VARCHAR(128)',
    "employment_type VARCHAR(32) DEFAULT 'permanent'",
    'date_joined DATE',
    'national_id VARCHAR(64)',
    'tsc_number VARCHAR(64)',
    'qualifications TEXT',
    'basic_salary NUMERIC(12,2)',
    "status VARCHAR(32) NOT NULL DEFAULT 'active'",
    'emergency_contact VARCHAR(255)',
  ]) {
    await q(`ALTER TABLE teachers ADD COLUMN IF NOT EXISTS ${column};`);
  }
  // Backfill names for staff rows created before names lived on the profile.
  await q(`UPDATE teachers t SET first_name = u.first_name, last_name = u.last_name, email = u.email
           FROM users u WHERE t.user_id = u.id AND t.first_name IS NULL;`);

  await q(`
    CREATE TABLE IF NOT EXISTS parents (
      id VARCHAR(64) PRIMARY KEY,
      user_id VARCHAR(64) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      national_id VARCHAR(64),
      occupation VARCHAR(128),
      phone VARCHAR(64),
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );`);

  await q(`
    CREATE TABLE IF NOT EXISTS students (
      id VARCHAR(64) PRIMARY KEY,
      student_id VARCHAR(64) NOT NULL UNIQUE,
      first_name VARCHAR(128) NOT NULL,
      last_name VARCHAR(128) NOT NULL,
      grade VARCHAR(64),
      section VARCHAR(128),
      email VARCHAR(255),
      guardian_name VARCHAR(255),
      guardian_phone VARCHAR(64),
      avatar_url TEXT,
      gpa NUMERIC(3,2),
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );`);
  for (const column of ['grade', 'section', 'email']) {
    await q(`ALTER TABLE students ALTER COLUMN ${column} DROP NOT NULL;`);
  }
  for (const column of [
    'user_id VARCHAR(64)',
    'middle_name VARCHAR(128)',
    'class_id VARCHAR(64)',
    'date_of_birth DATE',
    'gender VARCHAR(16)',
    "status VARCHAR(32) NOT NULL DEFAULT 'active'",
    'admission_date DATE',
    'upi_number VARCHAR(64)',
    'birth_certificate_no VARCHAR(64)',
    'nationality VARCHAR(64)',
    'religion VARCHAR(64)',
    'address TEXT',
    'previous_school VARCHAR(255)',
    'blood_group VARCHAR(8)',
    'allergies TEXT',
    'medical_notes TEXT',
    "boarding_status VARCHAR(16) DEFAULT 'day'",
    'dormitory_id VARCHAR(64)',
    'transport_route_id VARCHAR(64)',
    'transport_stop VARCHAR(128)',
    'updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP',
  ]) {
    await q(`ALTER TABLE students ADD COLUMN IF NOT EXISTS ${column};`);
  }
  await q(`CREATE INDEX IF NOT EXISTS students_class_idx ON students (class_id);`);

  await q(`
    CREATE TABLE IF NOT EXISTS guardians (
      id VARCHAR(64) PRIMARY KEY,
      first_name VARCHAR(128) NOT NULL,
      last_name VARCHAR(128) NOT NULL,
      phone VARCHAR(64) NOT NULL,
      email VARCHAR(255),
      national_id VARCHAR(64),
      occupation VARCHAR(128),
      address TEXT,
      user_id VARCHAR(64) REFERENCES users(id) ON DELETE SET NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );`);
  await q(`
    CREATE TABLE IF NOT EXISTS student_guardians (
      student_id VARCHAR(64) NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      guardian_id VARCHAR(64) NOT NULL REFERENCES guardians(id) ON DELETE CASCADE,
      relationship VARCHAR(64) NOT NULL DEFAULT 'Parent',
      is_primary BOOLEAN NOT NULL DEFAULT FALSE,
      can_pickup BOOLEAN NOT NULL DEFAULT TRUE,
      PRIMARY KEY (student_id, guardian_id)
    );`);

  await q(`
    CREATE TABLE IF NOT EXISTS enrollments (
      id VARCHAR(64) PRIMARY KEY,
      class_id VARCHAR(64) NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
      student_id VARCHAR(64) NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      enrolled_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT unique_class_student UNIQUE (class_id, student_id)
    );`);

  await q(`
    CREATE TABLE IF NOT EXISTS teacher_assignments (
      id VARCHAR(64) PRIMARY KEY,
      teacher_id VARCHAR(64) NOT NULL REFERENCES teachers(id) ON DELETE CASCADE,
      class_id VARCHAR(64) NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
      subject_id VARCHAR(64) NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
      academic_year VARCHAR(64),
      term_id VARCHAR(64),
      is_active BOOLEAN DEFAULT TRUE,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT unique_teacher_class_subject UNIQUE (teacher_id, class_id, subject_id, term_id)
    );`);

  /* ---------------- departments & responsibilities ---------------- */
  await q(`
    CREATE TABLE IF NOT EXISTS departments (
      id VARCHAR(64) PRIMARY KEY,
      name VARCHAR(128) NOT NULL UNIQUE,
      head_staff_id VARCHAR(64) REFERENCES teachers(id) ON DELETE SET NULL,
      description TEXT,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );`);
  await syncDepartments();
  // Responsibilities held by staff (Deputy – Discipline, Director of Studies, Games master…).
  await q(`
    CREATE TABLE IF NOT EXISTS staff_positions (
      id VARCHAR(64) PRIMARY KEY,
      staff_id VARCHAR(64) NOT NULL REFERENCES teachers(id) ON DELETE CASCADE,
      position VARCHAR(48) NOT NULL,
      assigned_by VARCHAR(255),
      assigned_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT unique_staff_position UNIQUE (staff_id, position)
    );`);

  /* ---------------- admissions ---------------- */
  await q(`
    CREATE TABLE IF NOT EXISTS admission_applications (
      id VARCHAR(64) PRIMARY KEY,
      application_no VARCHAR(64) NOT NULL UNIQUE,
      first_name VARCHAR(128) NOT NULL,
      last_name VARCHAR(128) NOT NULL,
      date_of_birth DATE,
      gender VARCHAR(16),
      applying_for VARCHAR(64) NOT NULL,
      previous_school VARCHAR(255),
      guardian_name VARCHAR(255) NOT NULL,
      guardian_phone VARCHAR(64) NOT NULL,
      guardian_email VARCHAR(255),
      guardian_relationship VARCHAR(64),
      notes TEXT,
      source VARCHAR(32) NOT NULL DEFAULT 'office',
      status VARCHAR(32) NOT NULL DEFAULT 'submitted'
        CHECK (status IN ('submitted','reviewing','interview','accepted','rejected','enrolled','withdrawn')),
      interview_date DATE,
      decision_notes TEXT,
      student_id VARCHAR(64),
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );`);

  /* ---------------- attendance ---------------- */
  await q(`
    CREATE TABLE IF NOT EXISTS attendance (
      id VARCHAR(128) PRIMARY KEY,
      student_id VARCHAR(64) NOT NULL,
      class_id VARCHAR(64) NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
      term_id VARCHAR(64) NOT NULL,
      date VARCHAR(10) NOT NULL,
      status VARCHAR(16) NOT NULL,
      remarks TEXT,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT unique_student_date_class UNIQUE (student_id, date, class_id)
    );`);
  await q(`ALTER TABLE attendance DROP CONSTRAINT IF EXISTS attendance_status_check;`);
  await q(`ALTER TABLE attendance ADD CONSTRAINT attendance_status_check
           CHECK (status IN ('present', 'absent', 'late', 'excused'));`);
  await q(`ALTER TABLE attendance ADD COLUMN IF NOT EXISTS recorded_by VARCHAR(255);`);
  await q(`CREATE INDEX IF NOT EXISTS attendance_date_idx ON attendance (date);`);

  /* ---------------- timetable ---------------- */
  await q(`
    CREATE TABLE IF NOT EXISTS timetable_periods (
      id VARCHAR(64) PRIMARY KEY,
      name VARCHAR(64) NOT NULL,
      start_time VARCHAR(5) NOT NULL,
      end_time VARCHAR(5) NOT NULL,
      is_break BOOLEAN NOT NULL DEFAULT FALSE,
      sort_order INT NOT NULL DEFAULT 0
    );`);
  await q(`
    CREATE TABLE IF NOT EXISTS timetable_entries (
      id VARCHAR(64) PRIMARY KEY,
      class_id VARCHAR(64) NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
      day_of_week INT NOT NULL CHECK (day_of_week BETWEEN 1 AND 7),
      period_id VARCHAR(64) NOT NULL REFERENCES timetable_periods(id) ON DELETE CASCADE,
      subject_id VARCHAR(64) REFERENCES subjects(id) ON DELETE SET NULL,
      teacher_id VARCHAR(64) REFERENCES teachers(id) ON DELETE SET NULL,
      room VARCHAR(64),
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT timetable_class_slot UNIQUE (class_id, day_of_week, period_id)
    );`);

  /* ---------------- assessments ---------------- */
  await q(`
    CREATE TABLE IF NOT EXISTS assessments (
      id VARCHAR(64) PRIMARY KEY,
      title VARCHAR(255) NOT NULL,
      class_id VARCHAR(64) NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
      subject_id VARCHAR(64) NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
      term_id VARCHAR(64) NOT NULL,
      assessment_type VARCHAR(64) NOT NULL,
      evaluation_system VARCHAR(32) NOT NULL CHECK (evaluation_system IN ('numeric', 'cbc')),
      max_score NUMERIC(6,2) DEFAULT 100.00,
      weightage NUMERIC(5,2) DEFAULT 30.00,
      strand_name VARCHAR(255),
      sub_strand VARCHAR(255),
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );`);
  await q(`ALTER TABLE assessments ADD COLUMN IF NOT EXISTS due_date VARCHAR(64);`);
  await q(`ALTER TABLE assessments ADD COLUMN IF NOT EXISTS instructions TEXT;`);
  await q(`ALTER TABLE assessments ADD COLUMN IF NOT EXISTS is_published BOOLEAN NOT NULL DEFAULT TRUE;`);
  await q(`ALTER TABLE assessments ADD COLUMN IF NOT EXISTS created_by VARCHAR(255);`);

  await q(`
    CREATE TABLE IF NOT EXISTS results (
      id VARCHAR(128) PRIMARY KEY,
      assessment_id VARCHAR(64) NOT NULL REFERENCES assessments(id) ON DELETE CASCADE,
      student_id VARCHAR(64) NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      class_id VARCHAR(64) NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
      subject_id VARCHAR(64) NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
      term_id VARCHAR(64) NOT NULL,
      evaluation_system VARCHAR(32) NOT NULL,
      raw_score NUMERIC(6,2),
      percentage NUMERIC(5,2),
      grade_letter VARCHAR(8),
      cbc_rating VARCHAR(8),
      teacher_comment TEXT,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT unique_student_assessment UNIQUE (assessment_id, student_id, term_id)
    );`);

  await q(`
    CREATE TABLE IF NOT EXISTS assignment_submissions (
      id VARCHAR(64) PRIMARY KEY,
      assessment_id VARCHAR(64) NOT NULL REFERENCES assessments(id) ON DELETE CASCADE,
      student_id VARCHAR(64) NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      submission_text TEXT,
      file_name VARCHAR(255),
      file_size VARCHAR(64),
      file_url TEXT,
      attachment_type VARCHAR(64),
      external_link TEXT,
      comments TEXT,
      status VARCHAR(32) DEFAULT 'submitted',
      submitted_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT unique_student_submission UNIQUE (assessment_id, student_id)
    );`);

  await q(`
    CREATE TABLE IF NOT EXISTS report_comments (
      student_id VARCHAR(64) NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      term_id VARCHAR(64) NOT NULL,
      class_teacher_comment TEXT,
      principal_comment TEXT,
      conduct VARCHAR(64),
      next_term_begins DATE,
      updated_by VARCHAR(255),
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (student_id, term_id)
    );`);

  /* ---------------- finance ---------------- */
  await q(`
    CREATE TABLE IF NOT EXISTS fee_structures (
      id VARCHAR(64) PRIMARY KEY,
      name VARCHAR(255) NOT NULL,
      term_id VARCHAR(64) NOT NULL,
      grade VARCHAR(64),
      boarding_status VARCHAR(16),
      due_date DATE,
      is_active BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );`);
  await q(`
    CREATE TABLE IF NOT EXISTS fee_structure_items (
      id VARCHAR(64) PRIMARY KEY,
      fee_structure_id VARCHAR(64) NOT NULL REFERENCES fee_structures(id) ON DELETE CASCADE,
      name VARCHAR(255) NOT NULL,
      amount NUMERIC(12,2) NOT NULL CHECK (amount >= 0),
      is_optional BOOLEAN NOT NULL DEFAULT FALSE,
      sort_order INT NOT NULL DEFAULT 0
    );`);
  await q(`
    CREATE TABLE IF NOT EXISTS invoices (
      id VARCHAR(64) PRIMARY KEY,
      invoice_no VARCHAR(64) NOT NULL UNIQUE,
      student_id VARCHAR(64) NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      term_id VARCHAR(64),
      fee_structure_id VARCHAR(64),
      issue_date DATE NOT NULL DEFAULT CURRENT_DATE,
      due_date DATE,
      total NUMERIC(12,2) NOT NULL DEFAULT 0,
      notes TEXT,
      status VARCHAR(16) NOT NULL DEFAULT 'issued' CHECK (status IN ('draft','issued','void')),
      created_by VARCHAR(255),
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );`);
  await q(`CREATE INDEX IF NOT EXISTS invoices_student_idx ON invoices (student_id);`);
  await q(`
    CREATE TABLE IF NOT EXISTS invoice_lines (
      id VARCHAR(64) PRIMARY KEY,
      invoice_id VARCHAR(64) NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
      description VARCHAR(255) NOT NULL,
      amount NUMERIC(12,2) NOT NULL
    );`);
  await q(`
    CREATE TABLE IF NOT EXISTS fee_payments (
      id VARCHAR(64) PRIMARY KEY,
      receipt_no VARCHAR(64) NOT NULL UNIQUE,
      student_id VARCHAR(64) NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      invoice_id VARCHAR(64),
      amount NUMERIC(12,2) NOT NULL CHECK (amount > 0),
      method VARCHAR(16) NOT NULL CHECK (method IN ('cash','bank','mpesa','cheque','card','other')),
      reference VARCHAR(128),
      paid_at DATE NOT NULL DEFAULT CURRENT_DATE,
      payer_name VARCHAR(255),
      notes TEXT,
      status VARCHAR(16) NOT NULL DEFAULT 'completed' CHECK (status IN ('completed','reversed')),
      received_by VARCHAR(255),
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );`);
  await q(`CREATE INDEX IF NOT EXISTS fee_payments_student_idx ON fee_payments (student_id);`);
  await q(`CREATE UNIQUE INDEX IF NOT EXISTS fee_payments_reference_unique
           ON fee_payments (method, reference) WHERE reference IS NOT NULL AND status = 'completed';`);

  // M-Pesa STK push request log. Successful callbacks create a fee_payments row.
  await q(`
    CREATE TABLE IF NOT EXISTS payments (
      id VARCHAR(128) PRIMARY KEY,
      checkout_request_id VARCHAR(128) UNIQUE NOT NULL,
      merchant_request_id VARCHAR(128),
      student_id VARCHAR(64) NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      parent_id VARCHAR(64),
      parent_phone VARCHAR(20) NOT NULL,
      amount NUMERIC(12,2) NOT NULL,
      mpesa_receipt_number VARCHAR(64) UNIQUE,
      transaction_date VARCHAR(32),
      status VARCHAR(32) NOT NULL DEFAULT 'PENDING',
      result_code INTEGER,
      result_desc TEXT,
      raw_callback_payload TEXT,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );`);
  await q(`ALTER TABLE payments ADD COLUMN IF NOT EXISTS fee_payment_id VARCHAR(64);`);

  await q(`
    CREATE TABLE IF NOT EXISTS expenses (
      id VARCHAR(64) PRIMARY KEY,
      category VARCHAR(64) NOT NULL,
      description VARCHAR(255) NOT NULL,
      amount NUMERIC(12,2) NOT NULL CHECK (amount > 0),
      spent_on DATE NOT NULL DEFAULT CURRENT_DATE,
      payee VARCHAR(255),
      reference VARCHAR(128),
      recorded_by VARCHAR(255),
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );`);

  /* ---------------- communication & calendar ---------------- */
  await q(`
    CREATE TABLE IF NOT EXISTS announcements (
      id VARCHAR(64) PRIMARY KEY,
      title VARCHAR(255) NOT NULL,
      body TEXT NOT NULL,
      audience VARCHAR(32) NOT NULL DEFAULT 'all'
        CHECK (audience IN ('all','staff','parents','students')),
      class_id VARCHAR(64),
      priority VARCHAR(16) NOT NULL DEFAULT 'normal' CHECK (priority IN ('normal','important','urgent')),
      is_pinned BOOLEAN NOT NULL DEFAULT FALSE,
      author VARCHAR(255),
      published_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      expires_at DATE
    );`);
  await q(`
    CREATE TABLE IF NOT EXISTS message_outbox (
      id VARCHAR(64) PRIMARY KEY,
      channel VARCHAR(16) NOT NULL CHECK (channel IN ('sms','email')),
      recipient VARCHAR(255) NOT NULL,
      recipient_name VARCHAR(255),
      subject VARCHAR(255),
      body TEXT NOT NULL,
      status VARCHAR(16) NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','sent','failed')),
      batch_id VARCHAR(64),
      error TEXT,
      created_by VARCHAR(255),
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      sent_at TIMESTAMP
    );`);
  await q(`
    CREATE TABLE IF NOT EXISTS events (
      id VARCHAR(64) PRIMARY KEY,
      title VARCHAR(255) NOT NULL,
      description TEXT,
      category VARCHAR(32) NOT NULL DEFAULT 'academic'
        CHECK (category IN ('academic','exam','holiday','meeting','sports','cultural','other')),
      start_date DATE NOT NULL,
      end_date DATE,
      location VARCHAR(255),
      audience VARCHAR(32) NOT NULL DEFAULT 'all',
      created_by VARCHAR(255),
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );`);

  /* ---------------- student welfare ---------------- */
  await q(`
    CREATE TABLE IF NOT EXISTS discipline_records (
      id VARCHAR(64) PRIMARY KEY,
      student_id VARCHAR(64) NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      incident_date DATE NOT NULL DEFAULT CURRENT_DATE,
      category VARCHAR(64) NOT NULL,
      severity VARCHAR(16) NOT NULL DEFAULT 'minor' CHECK (severity IN ('minor','moderate','major')),
      description TEXT NOT NULL,
      action_taken TEXT,
      parent_notified BOOLEAN NOT NULL DEFAULT FALSE,
      reported_by VARCHAR(255),
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );`);
  await q(`
    CREATE TABLE IF NOT EXISTS clinic_visits (
      id VARCHAR(64) PRIMARY KEY,
      student_id VARCHAR(64) NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      visit_date DATE NOT NULL DEFAULT CURRENT_DATE,
      complaint TEXT NOT NULL,
      treatment TEXT,
      referred BOOLEAN NOT NULL DEFAULT FALSE,
      sent_home BOOLEAN NOT NULL DEFAULT FALSE,
      attended_by VARCHAR(255),
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );`);

  /* ---------------- library ---------------- */
  await q(`
    CREATE TABLE IF NOT EXISTS library_books (
      id VARCHAR(64) PRIMARY KEY,
      isbn VARCHAR(32),
      title VARCHAR(255) NOT NULL,
      author VARCHAR(255),
      category VARCHAR(128),
      publisher VARCHAR(255),
      shelf VARCHAR(64),
      copies_total INT NOT NULL DEFAULT 1 CHECK (copies_total >= 0),
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );`);
  await q(`
    CREATE TABLE IF NOT EXISTS library_loans (
      id VARCHAR(64) PRIMARY KEY,
      book_id VARCHAR(64) NOT NULL REFERENCES library_books(id) ON DELETE CASCADE,
      student_id VARCHAR(64) REFERENCES students(id) ON DELETE CASCADE,
      staff_id VARCHAR(64) REFERENCES teachers(id) ON DELETE CASCADE,
      issued_on DATE NOT NULL DEFAULT CURRENT_DATE,
      due_on DATE NOT NULL,
      returned_on DATE,
      fine_amount NUMERIC(10,2) NOT NULL DEFAULT 0,
      issued_by VARCHAR(255),
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );`);

  /* ---------------- transport & boarding ---------------- */
  await q(`
    CREATE TABLE IF NOT EXISTS transport_routes (
      id VARCHAR(64) PRIMARY KEY,
      name VARCHAR(128) NOT NULL,
      vehicle_reg VARCHAR(32),
      vehicle_capacity INT,
      driver_name VARCHAR(255),
      driver_phone VARCHAR(64),
      stops TEXT,
      term_fee NUMERIC(12,2) DEFAULT 0,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );`);
  await q(`
    CREATE TABLE IF NOT EXISTS dormitories (
      id VARCHAR(64) PRIMARY KEY,
      name VARCHAR(128) NOT NULL,
      gender VARCHAR(16),
      capacity INT NOT NULL DEFAULT 0,
      patron VARCHAR(255),
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );`);

  /* ---------------- audit ---------------- */
  await q(`
    CREATE TABLE IF NOT EXISTS audit_logs (
      id VARCHAR(128) PRIMARY KEY,
      action VARCHAR(128) NOT NULL,
      entity VARCHAR(64) NOT NULL,
      class_id VARCHAR(64),
      term_id VARCHAR(64),
      subject_id VARCHAR(64),
      date VARCHAR(10),
      actor VARCHAR(255) NOT NULL,
      details TEXT NOT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );`);
  await q(`ALTER TABLE audit_logs ADD COLUMN IF NOT EXISTS entity_id VARCHAR(128);`);
  await q(`CREATE INDEX IF NOT EXISTS audit_logs_created_idx ON audit_logs (created_at DESC);`);

  // Legacy tables retained for the Greenfield demo history; not used by new modules.
  await q(`
    CREATE TABLE IF NOT EXISTS parent_students (
      id VARCHAR(64) PRIMARY KEY,
      parent_id VARCHAR(64),
      parent_user_id VARCHAR(64) NOT NULL,
      parent_name VARCHAR(255) NOT NULL,
      parent_email VARCHAR(255) NOT NULL,
      parent_phone VARCHAR(20) NOT NULL,
      student_id VARCHAR(64) NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      relationship VARCHAR(64) DEFAULT 'Parent/Guardian'
    );`);
  await q(`
    CREATE TABLE IF NOT EXISTS student_fee_accounts (
      id VARCHAR(64) PRIMARY KEY,
      student_id VARCHAR(64) NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      term_id VARCHAR(64) NOT NULL,
      account_number VARCHAR(64) UNIQUE NOT NULL,
      fee_structure_name VARCHAR(128),
      total_billed NUMERIC(10,2) NOT NULL DEFAULT 0,
      amount_paid NUMERIC(10,2) NOT NULL DEFAULT 0,
      balance NUMERIC(10,2) NOT NULL DEFAULT 0,
      status VARCHAR(32) NOT NULL DEFAULT 'PENDING',
      due_date VARCHAR(10),
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT unique_student_term_fee UNIQUE (student_id, term_id)
    );`);

  await migrateLegacyData();
}

/**
 * Carries data from the first version of the platform into the new modules.
 * Every statement is idempotent and does nothing on schemas without legacy rows.
 */
async function migrateLegacyData() {
  // Homeroom class from the earliest course enrollment.
  await q(`UPDATE students s SET class_id = (
             SELECT e.class_id FROM enrollments e WHERE e.student_id = s.id ORDER BY e.enrolled_at LIMIT 1)
           WHERE s.class_id IS NULL AND EXISTS (SELECT 1 FROM enrollments e WHERE e.student_id = s.id);`);

  // Parent–student links → guardians (with their portal login when one exists).
  await q(`INSERT INTO guardians (id, first_name, last_name, phone, email, user_id)
           SELECT DISTINCT ON (ps.parent_user_id)
                  'gdn_legacy_' || ps.parent_user_id,
                  split_part(ps.parent_name, ' ', 1),
                  COALESCE(NULLIF(trim(substr(ps.parent_name, length(split_part(ps.parent_name, ' ', 1)) + 1)), ''), '-'),
                  ps.parent_phone, ps.parent_email,
                  (SELECT u.id FROM users u WHERE u.id = ps.parent_user_id)
           FROM parent_students ps
           ON CONFLICT (id) DO NOTHING;`);
  await q(`INSERT INTO student_guardians (student_id, guardian_id, relationship, is_primary)
           SELECT ps.student_id, 'gdn_legacy_' || ps.parent_user_id, COALESCE(ps.relationship, 'Parent'), TRUE
           FROM parent_students ps
           ON CONFLICT (student_id, guardian_id) DO NOTHING;`);

  // Old fee accounts → an invoice plus an opening payment, so balances carry over.
  await q(`INSERT INTO invoices (id, invoice_no, student_id, term_id, due_date, total, notes, created_by)
           SELECT 'inv_legacy_' || fa.id, 'MIG-' || fa.account_number, fa.student_id, fa.term_id,
                  CASE WHEN fa.due_date ~ '^\\d{4}-\\d{2}-\\d{2}$' THEN fa.due_date::date END,
                  fa.total_billed, 'Migrated from the previous fee account', 'System migration'
           FROM student_fee_accounts fa
           ON CONFLICT (id) DO NOTHING;`);
  await q(`INSERT INTO fee_payments (id, receipt_no, student_id, invoice_id, amount, method, notes, received_by)
           SELECT 'pay_legacy_' || fa.id, 'MIG-' || fa.account_number, fa.student_id, 'inv_legacy_' || fa.id,
                  fa.amount_paid, 'other', 'Amount paid before migration', 'System migration'
           FROM student_fee_accounts fa WHERE fa.amount_paid > 0
           ON CONFLICT (id) DO NOTHING;`);
}

/** Default settings for a newly created school workspace. */
export const DEFAULT_SETTINGS: Record<string, unknown> = {
  currency: 'KES',
  timezone: 'Africa/Nairobi',
  country: 'Kenya',
  curriculum: 'CBC',
  motto: '',
  address: '',
  phone: '',
  email: '',
  website: '',
  primary_color: '#1f4d3a',
  admission_prefix: 'ADM',
  invoice_prefix: 'INV',
  receipt_prefix: 'RCT',
  library_loan_days: 14,
  library_daily_fine: 10,
  grading_scale: [
    { min: 80, grade: 'A', cbc: 'EE', remark: 'Exceeding expectations' },
    { min: 70, grade: 'B', cbc: 'ME', remark: 'Meeting expectations' },
    { min: 55, grade: 'C', cbc: 'ME', remark: 'Meeting expectations' },
    { min: 40, grade: 'D', cbc: 'AE', remark: 'Approaching expectations' },
    { min: 0, grade: 'E', cbc: 'BE', remark: 'Below expectations' },
  ],
  working_days: [1, 2, 3, 4, 5],
};

/**
 * Makes sure every department name used on subjects or staff records exists as a department.
 * Runs after seeding and whenever subjects or staff are saved.
 */
export async function syncDepartments(db: { query: (sql: string, params?: any[]) => Promise<any> } = database) {
  await db.query(`INSERT INTO departments (id, name)
           SELECT 'dept_' || md5(n), n FROM (
             SELECT DISTINCT department AS n FROM subjects WHERE department IS NOT NULL AND department <> ''
             UNION SELECT DISTINCT department FROM teachers WHERE department IS NOT NULL AND department <> ''
           ) x
           ON CONFLICT (name) DO NOTHING;`);
}
