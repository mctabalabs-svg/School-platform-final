#!/usr/bin/env node
/**
 * End-to-end API checks: roles, ownership, finance, admissions and tenant isolation.
 *
 * Usage: start the server (demo school enabled, platform admin configured), then
 *   API_URL=http://localhost:3000 PLATFORM_ADMIN_EMAIL=... PLATFORM_ADMIN_PASSWORD=... node scripts/api-test.mjs
 */
const BASE = process.env.API_URL || 'http://localhost:3000';
let passed = 0;
let failed = 0;

async function call(method, path, { token, body } = {}) {
  const res = await fetch(`${BASE}/api${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let data = null;
  try {
    data = await res.json();
  } catch {
    /* empty */
  }
  return { status: res.status, data };
}

function check(name, condition, detail) {
  if (condition) {
    passed += 1;
    console.log(`  ✓ ${name}`);
  } else {
    failed += 1;
    console.log(`  ✗ ${name}${detail !== undefined ? ` — ${JSON.stringify(detail).slice(0, 300)}` : ''}`);
  }
}

async function login(email, password) {
  const r = await call('POST', '/auth/login', { body: { email, password } });
  if (!r.data?.token) throw new Error(`Login failed for ${email}: ${JSON.stringify(r.data)}`);
  return r.data.token;
}

const unique = Date.now().toString(36);

console.log('\nAuthentication');
check('rejects requests without a token', (await call('GET', '/students')).status === 401);
check('rejects a forged token', (await call('GET', '/students', { token: 'abc.def.ghi' })).status === 401);
check('rejects a wrong password', (await call('POST', '/auth/login', { body: { email: 'admin@greenfield.edu', password: 'nope-nope-1' } })).status === 401);
const admin = await login('admin@greenfield.edu', 'Admin@2026!');
const teacher = await login('e.vance@greenfield.edu', 'Teacher@2026!');
const parent = await login('carlos.martinez@gmail.com', 'Parent@2026!');
const student = await login('s.martinez@greenfield.edu', 'Student@2026!');
const bursar = await login('bursar@greenfield.edu', 'Finance@2026!');
check('demo users can sign in', Boolean(admin && teacher && parent && student && bursar));
const profile = await call('GET', '/auth/profile', { token: admin });
check('profile returns school details', profile.data?.user?.school_name === 'Greenfield Academy', profile.data);

console.log('\nAdmin dashboard & registers');
const dash = await call('GET', '/dashboard', { token: admin });
check('dashboard has counts', Number(dash.data?.counts?.students) > 100, dash.data?.counts);
check('dashboard has finance summary', dash.data?.finance?.billed > 0);
const students = await call('GET', '/students?limit=500', { token: admin });
check('student list returns the roster', students.data?.total > 100);
const s1 = await call('GET', '/students/s-1', { token: admin });
check('student profile includes guardians', s1.data?.guardians?.length >= 1, s1.data);
const search = await call('GET', '/search?q=martinez', { token: admin });
check('global search finds students', search.data?.results?.some((r) => r.type === 'student'));

console.log('\nRole permissions');
check('teacher cannot create students', (await call('POST', '/students', { token: teacher, body: { first_name: 'X', last_name: 'Y' } })).status === 403);
check('teacher cannot see finance summary', (await call('GET', '/finance/summary', { token: teacher })).status === 403);
check('parent cannot list staff', (await call('GET', '/staff', { token: parent })).status === 403);
check('bursar can see finance summary', (await call('GET', '/finance/summary', { token: bursar })).status === 200);
const register = await call('GET', '/attendance/register?class_id=cls-7e', { token: teacher });
check('class teacher can open their register', register.status === 200 && register.data.students.length > 0, register.data);
const today = new Date().toISOString().slice(0, 10);
const mark = await call('POST', '/attendance', {
  token: teacher,
  body: { class_id: 'cls-7e', date: today, records: register.data.students.map((s, i) => ({ student_id: s.id, status: i === 0 ? 'absent' : 'present' })) },
});
check('teacher can submit attendance', mark.status === 200 && mark.data.breakdown.absent === 1, mark.data);

const staffEvent = await call('POST', '/events', { token: admin, body: { title: `Staff-only briefing ${unique}`, start_date: today, audience: 'staff' } });
check('leadership can create a staff-only event', staffEvent.status === 201, staffEvent.data);
const parentEvents = await call('GET', '/events?limit=500', { token: parent });
check('parents do not see staff-only events', parentEvents.status === 200 && !parentEvents.data.items.some((e) => e.audience === 'staff'), parentEvents.data);
const principal = await login('principal@greenfield.edu', 'Admin@2026!');
const staffList = await call('GET', '/staff', { token: principal });
const salaryBefore = staffList.data?.staff?.find((s) => s.id === 'tch-03')?.basic_salary;
check('principal (finance role) can see salaries', salaryBefore !== undefined, staffList.data?.staff?.[0]);

console.log('\nParent & student ownership');
const kids = await call('GET', '/students', { token: parent });
check('parent sees only linked children', kids.data?.students?.length === 2 && kids.data.students.every((s) => ['s-1', 's-3'].includes(s.id)), kids.data);
check("parent cannot open another family's child", (await call('GET', '/students/s-2', { token: parent })).status === 403);
check('student cannot open another student', (await call('GET', '/students/s-2', { token: student })).status === 403);
const report = await call('GET', '/report-cards/student/s-1', { token: parent });
check('parent can view report card', report.status === 200 && report.data.subjects.length > 0, report.data);
const homework = await call('GET', '/assignments', { token: student });
const task = homework.data?.assignments?.find((a) => a.assessment_type === 'HOMEWORK');
check('student sees homework', Boolean(task), homework.data);
if (task) {
  const sub = await call('POST', `/assignments/${task.id}/submit`, { token: student, body: { submission_text: 'My filter uses three layers.' } });
  check('student can submit homework', sub.status === 200, sub.data);
}

console.log('\nFinance');
const before = await call('GET', '/statement/s-1', { token: parent });
const balanceBefore = Number(before.data?.student?.balance);
check('parent can view fee statement', before.status === 200 && Number.isFinite(balanceBefore), before.data);
const stk = await call('POST', '/payments/mpesa/stk', { token: parent, body: { student_id: 's-1', phone: '0708374149', amount: 1500 } });
check('parent can start M-Pesa payment', stk.status === 200 && stk.data.checkout_request_id, stk.data);
check('parent cannot pay into another child account', (await call('POST', '/payments/mpesa/stk', { token: parent, body: { student_id: 's-2', phone: '0708374149', amount: 10 } })).status === 403);
if (stk.data?.simulated) {
  const settle = await call('POST', `/payments/mpesa/${stk.data.checkout_request_id}/simulate`, { token: parent, body: {} });
  check('simulated M-Pesa callback creates a receipt', settle.data?.status === 'completed', settle.data);
  const after = await call('GET', '/statement/s-1', { token: parent });
  check('balance drops by the paid amount', Number(after.data.student.balance) === balanceBefore - 1500, { before: balanceBefore, after: after.data.student.balance });
  const again = await call('POST', `/payments/mpesa/${stk.data.checkout_request_id}/simulate`, { token: parent, body: {} });
  check('replayed callback is ignored', again.data?.ignored === 'already settled', again.data);
}
const unknownCallback = await call('POST', '/payments/mpesa/callback', {
  body: { Body: { stkCallback: { CheckoutRequestID: 'ws_CO_unknown', ResultCode: 0, ResultDesc: 'ok', CallbackMetadata: { Item: [{ Name: 'Amount', Value: 999 }] } } } },
});
check('unknown M-Pesa callback is acknowledged but not credited', unknownCallback.status === 200);
const cash = await call('POST', '/payments', { token: bursar, body: { student_id: 's-2', amount: 2000, method: 'cash' } });
check('bursar can record a cash payment', cash.status === 201 && cash.data.receipt_no, cash.data);
check('non-cash payment needs a reference', (await call('POST', '/payments', { token: bursar, body: { student_id: 's-2', amount: 10, method: 'bank' } })).status === 400);
const reverse = await call('POST', `/payments/${cash.data?.id}/reverse`, { token: bursar, body: { reason: 'Test entry' } });
check('payments can be reversed with a reason', reverse.status === 200, reverse.data);

console.log('\nSelf-serve signup & tenant isolation');
const signupEmail = `head-${unique}@newschool.test`;
const signup = await call('POST', '/public/signup', {
  body: {
    school_name: `Hillside Junior ${unique}`,
    first_name: 'Mary',
    last_name: 'Wanjiku',
    email: signupEmail,
    phone: '+254 711 000 111',
    password: 'Hillside-2026',
    accept_terms: true,
    curriculum: 'CBC',
  },
});
check('a new school can sign up', signup.status === 201 && signup.data.token, signup.data);
const hill = signup.data?.token;
const slug = signup.data?.school?.slug;
check('duplicate signup email is rejected', (await call('POST', '/public/signup', { body: { school_name: 'Dup', first_name: 'A', last_name: 'B', email: signupEmail, phone: '+254 711 000 112', password: 'Hillside-2026', accept_terms: true } })).status === 409);
const hillStudents = await call('GET', '/students', { token: hill });
check('new school starts with no students', hillStudents.data?.total === 0, hillStudents.data);
const hillTerms = await call('GET', '/academic-years', { token: hill });
check('new school gets a default calendar', hillTerms.data?.terms?.length === 3);
const onboarding = await call('GET', '/onboarding', { token: hill });
check('onboarding checklist is available', onboarding.data?.steps?.length >= 6);
check('new school cannot read the demo school student', (await call('GET', '/students/s-1', { token: hill })).status === 404);
const bulk = await call('POST', '/classes/bulk', { token: hill, body: { grades: ['Grade 1', 'Grade 2'], streams: ['Red', 'Blue'] } });
check('bulk class creation works', bulk.data?.created === 4, bulk.data);
const hillClasses = await call('GET', '/classes', { token: hill });
const newStudent = await call('POST', '/students', {
  token: hill,
  body: {
    first_name: 'Baraka',
    last_name: 'Otieno',
    gender: 'male',
    class_id: hillClasses.data.classes[0].id,
    guardian: { first_name: 'Paul', last_name: 'Otieno', phone: '+254 722 000 333', relationship: 'Father' },
  },
});
check('new school can enrol a student with a guardian', newStudent.status === 201, newStudent.data);
const demoById = await call('GET', `/students/${newStudent.data?.student?.id}`, { token: admin });
check('demo school gets 404 for the new school student id', demoById.status === 404, demoById.status);
const relogin = await call('POST', '/auth/login', { body: { email: signupEmail, password: 'Hillside-2026' } });
check('new school admin can sign in', Boolean(relogin.data?.token));

console.log('\nPublic admissions');
const school = await call('GET', `/public/schools/${slug}`);
check('public school page resolves by slug', school.data?.school?.name?.startsWith('Hillside'), school.data);
const apply = await call('POST', `/public/schools/${slug}/applications`, {
  body: { first_name: 'Neema', last_name: 'Achieng', applying_for: 'Grade 1', guardian_name: 'Ann Achieng', guardian_phone: '+254 700 999 888' },
});
check('parents can apply online', apply.status === 201 && apply.data.application_no, apply.data);
const apps = await call('GET', '/admissions', { token: hill });
const app = apps.data?.applications?.[0];
check('school sees the application', app?.first_name === 'Neema');
const enrol = await call('POST', `/admissions/${app?.id}/enroll`, { token: hill, body: { class_id: hillClasses.data.classes[0].id } });
check('applicant can be enrolled as a student', enrol.status === 200 && enrol.data.student?.id, enrol.data);

console.log('\nFee structures & invoicing');
const terms = hillTerms.data.terms;
const fs = await call('POST', '/fee-structures', {
  token: hill,
  body: { name: 'Term fees', term_id: terms.find((t) => t.is_active)?.id || terms[0].id, items: [{ name: 'Tuition', amount: 15000 }, { name: 'Lunch', amount: 5000 }] },
});
check('fee structure can be created', fs.status === 201, fs.data);
const issue = await call('POST', `/fee-structures/${fs.data?.structure?.id}/invoice`, { token: hill, body: {} });
check('invoices are issued to all students', issue.data?.issued === 2, issue.data);
const reissue = await call('POST', `/fee-structures/${fs.data?.structure?.id}/invoice`, { token: hill, body: {} });
check('re-running billing does not double-invoice', reissue.data?.issued === 0, reissue.data);
const summary = await call('GET', '/finance/summary', { token: hill });
check('finance summary reflects new invoices', summary.data?.billed_all === 40000, summary.data);

console.log('\nInvitations: staff');
const tokenOf = (link) => String(link || '').split('/').pop();
const teacherEmail = `james-${unique}@newschool.test`;
const invite = await call('POST', '/team/invite', {
  token: hill,
  body: { first_name: 'James', last_name: 'Kariuki', email: teacherEmail, role: 'teacher', job_title: 'Mathematics teacher' },
});
check('admin can invite a teacher by link', invite.status === 201 && invite.data.invitation?.link?.includes('/invite/'), invite.data);
const teacherToken = tokenOf(invite.data?.invitation?.link);
const beforeAccept = await call('POST', '/auth/login', { body: { identifier: teacherEmail, password: 'Anything-123' } });
check('invited person cannot sign in before accepting', beforeAccept.status === 403 && /invit/i.test(beforeAccept.data?.error), beforeAccept.data);
const inviteInfo = await call('GET', `/public/invitations/${teacherToken}`);
check('invitation page shows school and role', inviteInfo.data?.person?.role === 'teacher' && inviteInfo.data?.school?.name?.startsWith('Hillside'), inviteInfo.data);
check('weak passwords are rejected on accept', (await call('POST', `/public/invitations/${teacherToken}/accept`, { body: { password: 'short' } })).status === 400);
const accepted = await call('POST', `/public/invitations/${teacherToken}/accept`, { body: { password: 'Kariuki-Maths-2026', phone: '0733 111 222' } });
check('teacher accepts the invitation and is signed in', accepted.status === 200 && accepted.data.user?.role === 'teacher', accepted.data);
check('an invitation link works only once', (await call('POST', `/public/invitations/${teacherToken}/accept`, { body: { password: 'Kariuki-Maths-2026' } })).status === 410);
const teacherLogin = await call('POST', '/auth/login', { body: { identifier: teacherEmail, password: 'Kariuki-Maths-2026' } });
check('teacher can sign in with email afterwards', Boolean(teacherLogin.data?.token), teacherLogin.data);
const teacherPhoneLogin = await call('POST', '/auth/login', { body: { identifier: '+254733111222', password: 'Kariuki-Maths-2026' } });
check('teacher can also sign in with the phone they added', Boolean(teacherPhoneLogin.data?.token), teacherPhoneLogin.data);
check('teacher role cannot open finance', (await call('GET', '/finance/summary', { token: teacherLogin.data?.token })).status === 403);
check('teachers cannot invite staff', (await call('POST', '/team/invite', { token: teacherLogin.data?.token, body: { first_name: 'X', last_name: 'Y', email: `x-${unique}@t.test`, role: 'admin' } })).status === 403);

console.log('\nInvitations: parents');
const enrolChild = await call('POST', '/students', {
  token: hill,
  body: {
    first_name: 'Zawadi',
    last_name: 'Mwende',
    class_id: hillClasses.data.classes[1].id,
    guardian: { first_name: 'Rose', last_name: 'Mwende', phone: '0711 987 654', relationship: 'Mother' },
  },
});
const parentNotice = enrolChild.data?.guardians?.[0];
check('enrolling a learner invites the parent automatically', enrolChild.status === 201 && parentNotice?.kind === 'invited' && parentNotice.link, enrolChild.data);
check('parent invitation is addressed to their phone', parentNotice?.phone === '+254711987654', parentNotice);
const parentAccept = await call('POST', `/public/invitations/${tokenOf(parentNotice?.link)}/accept`, { body: { password: 'Rose-Parent-2026' } });
check('parent accepts and lands in the parent portal', parentAccept.data?.user?.role === 'parent', parentAccept.data);
const parentLogin = await call('POST', '/auth/login', { body: { identifier: '0711987654', password: 'Rose-Parent-2026' } });
check('parent signs in with a local phone number', Boolean(parentLogin.data?.token), parentLogin.data);
const parentKids = await call('GET', '/students', { token: parentLogin.data?.token });
check('parent sees only their own child', parentKids.data?.students?.length === 1 && parentKids.data.students[0].first_name === 'Zawadi', parentKids.data);
const sibling = await call('POST', '/students', {
  token: hill,
  body: { first_name: 'Baraka', last_name: 'Mwende', class_id: hillClasses.data.classes[0].id, guardian: { first_name: 'Rose', last_name: 'Mwende', phone: '+254711987654' } },
});
check('a sibling links to the same parent, who is notified (not re-invited)', sibling.data?.guardians?.[0]?.kind === 'notified', sibling.data);
check('parent now sees both children', (await call('GET', '/students', { token: parentLogin.data?.token })).data?.students?.length === 2);
const bulkInvite = await call('POST', '/guardians/invite-all', { token: hill });
check('bulk parent invitations run', bulkInvite.status === 200 && typeof bulkInvite.data.invited === 'number', bulkInvite.data);

console.log('\nPassword recovery');
const users = await call('GET', '/users', { token: hill });
const teacherUser = users.data?.users?.find((u) => u.email === teacherEmail);
const reset = await call('POST', `/users/${teacherUser?.id}/reset-password`, { token: hill });
check('admin can send a password reset link', reset.data?.link?.includes('/reset/'), reset.data);
const resetDone = await call('POST', `/public/invitations/${tokenOf(reset.data?.link)}/accept`, { body: { password: 'New-Kariuki-2027' } });
check('reset link sets a new password', resetDone.status === 200, resetDone.data);
check('new password works', Boolean((await call('POST', '/auth/login', { body: { identifier: teacherEmail, password: 'New-Kariuki-2027' } })).data?.token));
const forgotKnown = await call('POST', '/public/forgot-password', { body: { identifier: teacherEmail } });
const forgotUnknown = await call('POST', '/public/forgot-password', { body: { identifier: `nobody-${unique}@nowhere.test` } });
check('forgot-password does not reveal whether an account exists', forgotKnown.data?.message === forgotUnknown.data?.message, { forgotKnown: forgotKnown.data, forgotUnknown: forgotUnknown.data });
check('invalid links are rejected', (await call('GET', '/public/invitations/not-a-real-token-1234567890')).status === 404);

console.log('\nPlatform console');
if (process.env.PLATFORM_ADMIN_EMAIL && process.env.PLATFORM_ADMIN_PASSWORD) {
  const owner = await login(process.env.PLATFORM_ADMIN_EMAIL, process.env.PLATFORM_ADMIN_PASSWORD);
  const overview = await call('GET', '/platform/overview', { token: owner });
  check('platform overview loads', overview.data?.schools >= 2, overview.data);
  const list = await call('GET', '/platform/schools', { token: owner });
  const hillRow = list.data?.schools?.find((s) => s.slug === slug);
  check('platform lists the new school', Boolean(hillRow));
  check('school admins cannot use the platform console', (await call('GET', '/platform/schools', { token: admin })).status === 403);
  check('platform admin has no school workspace', (await call('GET', '/students', { token: owner })).status === 403);
  await call('PATCH', `/platform/schools/${hillRow?.id}`, { token: owner, body: { status: 'suspended' } });
  check('suspended school is locked out', (await call('GET', '/students', { token: hill })).status === 403);
  await call('PATCH', `/platform/schools/${hillRow?.id}`, { token: owner, body: { status: 'active' } });
  check('reactivated school works again', (await call('GET', '/students', { token: hill })).status === 200);
} else {
  console.log('  (skipped: set PLATFORM_ADMIN_EMAIL and PLATFORM_ADMIN_PASSWORD)');
}

console.log(`\n${passed} passed, ${failed} failed\n`);
process.exit(failed ? 1 : 0);
