import { FormEvent, ReactNode, useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Building2, Check, CheckCircle2, Eye, EyeOff, GraduationCap, Mail, School, ShieldCheck } from 'lucide-react';
import { api } from '../lib/api';
import { usePublicConfig } from '../lib/useApi';
import { useAuth } from '../lib/auth';
import { BRAND, PLANS } from '../lib/brand';
import { Button, Checkbox, Field, Input, Loading, Notice, Select, Textarea, cx } from '../ui';
import { Logo } from './MarketingLayout';

/* ------------------------------------------------------------------ */
/* Shared split layout                                                  */
/* ------------------------------------------------------------------ */

function AuthShell({ children, aside }: { children: ReactNode; aside?: ReactNode }) {
  return (
    <div className="grid min-h-screen bg-white lg:grid-cols-[1fr_minmax(0,560px)]">
      <aside className="hero-glow relative hidden overflow-hidden p-12 text-white lg:flex lg:flex-col lg:justify-between">
        <div className="grid-lines absolute inset-0 opacity-60" aria-hidden />
        <div className="relative">
          <Logo light />
        </div>
        <div className="relative max-w-lg">{aside}</div>
        <p className="relative text-xs text-white/50">© {new Date().getFullYear()} {BRAND.name}</p>
      </aside>
      <div className="flex flex-col px-5 py-8 sm:px-10">
        <div className="mb-10 flex items-center justify-between lg:hidden">
          <Logo />
        </div>
        <div className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center">{children}</div>
      </div>
    </div>
  );
}

function PasswordInput(props: React.InputHTMLAttributes<HTMLInputElement>) {
  const [show, setShow] = useState(false);
  return (
    <div className="relative">
      <Input {...props} type={show ? 'text' : 'password'} className="pr-10" />
      <button type="button" onClick={() => setShow((s) => !s)} className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1.5 text-muted hover:text-ink" aria-label={show ? 'Hide password' : 'Show password'}>
        {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
      </button>
    </div>
  );
}

function homeFor(role: string) {
  return role === 'platform_admin' ? '/platform' : '/app';
}

/* ------------------------------------------------------------------ */
/* Login                                                                */
/* ------------------------------------------------------------------ */

const DEMO_ACCOUNTS = [
  { role: 'School admin', email: 'admin@greenfield.edu', password: 'Admin@2026!', note: 'Full school workspace' },
  { role: 'Deputy – Discipline', email: 'deputy@greenfield.edu', password: 'Deputy@2026!', note: 'Discipline, welfare, boarding' },
  { role: 'Teacher & HOD', email: 'e.vance@greenfield.edu', password: 'Teacher@2026!', note: 'Deputy Academics, Head of Sciences' },
  { role: 'Bursar', email: 'bursar@greenfield.edu', password: 'Finance@2026!', note: 'Fees, receipts, expenses' },
  { role: 'Board member', email: 'board@greenfield.edu', password: 'Board@2026!', note: 'View-only, whole school' },
  { role: 'Parent', email: 'carlos.martinez@gmail.com', password: 'Parent@2026!', note: 'Two children, M-Pesa' },
  { role: 'Student', email: 's.martinez@greenfield.edu', password: 'Student@2026!', note: 'Homework, results' },
];

export function LoginPage() {
  const { user, signIn } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [schools, setSchools] = useState<Array<{ id: string; name: string }> | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const config = usePublicConfig();
  const demo = Boolean(config?.demo);

  useEffect(() => {
    if (user) navigate(params.get('next') || homeFor(user.role), { replace: true });
  }, [user, navigate, params]);


  const submit = async (e?: FormEvent, schoolId?: string, override?: { email: string; password: string }) => {
    e?.preventDefault();
    setError('');
    setLoading(true);
    const creds = override || { email, password };
    try {
      const data = await api.post('/auth/login', { identifier: creds.email, password: creds.password, school_id: schoolId });
      if (data.choose_school) {
        setSchools(data.choose_school);
        return;
      }
      await signIn(data.token, data.user);
      navigate(params.get('next') || homeFor(data.user.role), { replace: true });
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthShell
      aside={
        <>
          <h2 className="font-display text-4xl font-semibold leading-tight">Welcome back to your school.</h2>
          <p className="mt-4 text-lg text-white/70">Leaders, teachers, bursars, parents and learners all sign in here — each to their own workspace.</p>
          <ul className="mt-8 space-y-3 text-sm text-white/80">
            {['Take today’s register', 'Check fee balances and pay by M-Pesa', 'View report cards and homework'].map((t) => (
              <li key={t} className="flex items-center gap-2.5">
                <Check className="h-4 w-4 text-gold-400" /> {t}
              </li>
            ))}
          </ul>
        </>
      }
    >
      {schools ? (
        <div>
          <button type="button" onClick={() => setSchools(null)} className="mb-6 inline-flex items-center gap-1.5 text-sm text-muted hover:text-ink">
            <ArrowLeft className="h-4 w-4" /> Back
          </button>
          <h1 className="font-display text-3xl font-semibold text-ink">Choose your school</h1>
          <p className="mt-2 text-sm text-muted">Your email is registered at more than one school.</p>
          <div className="mt-6 space-y-2">
            {schools.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => void submit(undefined, s.id)}
                className="flex w-full items-center gap-3 rounded-xl border border-line p-4 text-left transition hover:border-brand-300 hover:bg-brand-50/50"
              >
                <Building2 className="h-5 w-5 text-brand-600" />
                <span className="font-medium text-ink">{s.name}</span>
              </button>
            ))}
          </div>
        </div>
      ) : (
        <>
          <h1 className="font-display text-3xl font-semibold text-ink">Sign in</h1>
          <p className="mt-2 text-sm text-muted">
            New to {BRAND.name}?{' '}
            <Link to="/signup" className="font-semibold text-brand-700 hover:underline">
              Create your school
            </Link>
          </p>
          <form onSubmit={submit} className="mt-8 space-y-4">
            <Field label="Email or phone number" hint="Parents can sign in with the phone number the school has on file.">
              <Input value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" inputMode="email" required autoFocus placeholder="you@school.ac.ke or 0712 345 678" />
            </Field>
            <Field
              label={
                <span className="flex items-center justify-between">
                  Password
                  <Link to="/forgot-password" className="font-semibold text-brand-700 hover:underline">
                    Forgot password?
                  </Link>
                </span>
              }
            >
              <PasswordInput value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required />
            </Field>
            {error && <Notice tone="error">{error}</Notice>}
            <Button type="submit" size="lg" className="w-full" loading={loading}>
              Sign in
            </Button>
            <p className="text-center text-xs text-muted">Received an invitation? Open the link in your email or SMS to set up your account.</p>
          </form>

          {demo && (
            <div className={cx('mt-10 rounded-2xl border p-4', params.get('demo') ? 'border-gold-300 bg-gold-50' : 'border-line bg-paper')}>
              <p className="text-sm font-semibold text-ink">Explore the live demo</p>
              <p className="mt-0.5 text-xs text-muted">Greenfield Academy is a sample school. Pick a role to sign in instantly.{config?.preview ? ' This preview runs on demo data that resets from time to time.' : ''}</p>
              <div className="mt-3 grid gap-2 sm:grid-cols-2">
                {DEMO_ACCOUNTS.map((a) => (
                  <button
                    key={a.email}
                    type="button"
                    disabled={loading}
                    onClick={() => void submit(undefined, undefined, { email: a.email, password: a.password })}
                    className="rounded-xl border border-line bg-white px-3 py-2.5 text-left transition hover:border-brand-300 disabled:opacity-60"
                  >
                    <span className="block text-sm font-semibold text-ink">{a.role}</span>
                    <span className="block text-[11px] text-muted">{a.note}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </AuthShell>
  );
}

/* ------------------------------------------------------------------ */
/* Signup                                                               */
/* ------------------------------------------------------------------ */

const SCHOOL_TYPES = [
  ['pre_primary', 'Pre-primary / ECDE'],
  ['primary', 'Primary school'],
  ['junior_secondary', 'Junior school'],
  ['secondary', 'Secondary / senior school'],
  ['mixed', 'Mixed (several levels)'],
  ['college', 'College / TVET'],
];

const REGISTRANT_ROLES = [
  ['director', 'Director / owner'],
  ['principal', 'Principal / head teacher'],
  ['deputy_principal', 'Deputy principal'],
  ['administrator', 'School administrator'],
  ['bursar', 'Bursar / accountant'],
  ['teacher', 'Teacher'],
  ['other', 'Other'],
];
const OWNERSHIP = [
  ['private', 'Private'],
  ['public', 'Public'],
  ['faith_based', 'Faith-based'],
  ['community', 'Community'],
  ['international', 'International'],
];
const KENYA_COUNTIES = ['Baringo', 'Bomet', 'Bungoma', 'Busia', 'Elgeyo-Marakwet', 'Embu', 'Garissa', 'Homa Bay', 'Isiolo', 'Kajiado', 'Kakamega', 'Kericho', 'Kiambu', 'Kilifi', 'Kirinyaga', 'Kisii', 'Kisumu', 'Kitui', 'Kwale', 'Laikipia', 'Lamu', 'Machakos', 'Makueni', 'Mandera', 'Marsabit', 'Meru', 'Migori', 'Mombasa', "Murang'a", 'Nairobi', 'Nakuru', 'Nandi', 'Narok', 'Nyamira', 'Nyandarua', 'Nyeri', 'Samburu', 'Siaya', 'Taita-Taveta', 'Tana River', 'Tharaka-Nithi', 'Trans Nzoia', 'Turkana', 'Uasin Gishu', 'Vihiga', 'Wajir', 'West Pokot'];
const HEARD_ABOUT = ['Google search', 'Facebook / Instagram', 'WhatsApp', 'Another school', 'Event or conference', 'Our sales team', 'Other'];
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_RE = /^[+\d][\d\s()-]{8,20}$/;

function passwordChecks(password: string) {
  return [
    { ok: password.length >= 10, label: 'At least 10 characters' },
    { ok: /[A-Za-z]/.test(password) && /\d/.test(password), label: 'Letters and numbers' },
    { ok: /[A-Z]/.test(password) && /[a-z]/.test(password), label: 'Upper and lower case (recommended)' },
  ];
}

const STEP_FIELDS: Record<1 | 2 | 3, string[]> = {
  1: ['school_name', 'ownership', 'registration_number', 'knec_code', 'head_teacher_name', 'student_estimate'],
  2: ['county', 'sub_county', 'physical_address', 'official_phone', 'official_email', 'website'],
  3: ['first_name', 'last_name', 'email', 'phone', 'password', 'confirm', 'accept_terms', 'authorised'],
};

export function SignupPage() {
  const { signIn } = useAuth();
  const config = usePublicConfig();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const plan = PLANS.find((p) => p.id === params.get('plan'));
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [form, setForm] = useState({
    // The school (official record)
    school_name: '',
    school_type: 'mixed',
    curriculum: 'CBC',
    ownership: 'private',
    registration_number: '',
    registration_pending: false,
    knec_code: '',
    head_teacher_name: '',
    student_estimate: '',
    // Location & contacts (the school's own, not a person's)
    county: '',
    sub_county: '',
    physical_address: '',
    official_phone: '',
    official_email: '',
    website: '',
    // The administrator's personal login
    first_name: '',
    last_name: '',
    registrant_role: 'administrator',
    email: '',
    phone: '',
    heard_about: '',
    password: '',
    confirm: '',
    accept_terms: false,
    authorised: false,
  });
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => {
    setForm((f) => ({ ...f, [k]: e.target.value }));
    setFieldErrors((errs) => ({ ...errs, [k]: '' }));
  };
  const toggle = (k: 'registration_pending' | 'accept_terms' | 'authorised') => (checked: boolean) => {
    setForm((f) => ({ ...f, [k]: checked }));
    setFieldErrors((errs) => ({ ...errs, [k]: '', ...(k === 'registration_pending' ? { registration_number: '' } : {}) }));
  };
  const checks = passwordChecks(form.password);

  const validateStep = (n: 1 | 2 | 3) => {
    const errs: Record<string, string> = {};
    if (n === 1) {
      if (form.school_name.trim().length < 3) errs.school_name = 'Enter the school’s full official name.';
      if (!form.registration_number.trim() && !form.registration_pending) errs.registration_number = 'Enter the registration number, or tick that registration is in progress.';
      if (!form.head_teacher_name.trim()) errs.head_teacher_name = 'Enter the head teacher’s or principal’s name.';
    }
    if (n === 2) {
      if (!form.county) errs.county = 'Choose the county.';
      if (form.physical_address.trim().length < 5) errs.physical_address = 'Enter where the school is located.';
      if (!PHONE_RE.test(form.official_phone.trim())) errs.official_phone = 'Enter the school’s phone number.';
      if (!EMAIL_RE.test(form.official_email.trim())) errs.official_email = 'Enter the school’s email address.';
    }
    if (n === 3) {
      if (!form.first_name.trim()) errs.first_name = 'Enter your first name.';
      if (!form.last_name.trim()) errs.last_name = 'Enter your last name.';
      if (!EMAIL_RE.test(form.email.trim())) errs.email = 'Enter a valid email address.';
      if (!PHONE_RE.test(form.phone.trim())) errs.phone = 'Enter a valid phone number.';
      if (!checks[0].ok || !checks[1].ok) errs.password = 'Use at least 10 characters with letters and numbers.';
      if (form.confirm !== form.password) errs.confirm = 'The passwords don’t match.';
      if (!form.authorised) errs.authorised = 'Please confirm you are authorised to register this school.';
      if (!form.accept_terms) errs.accept_terms = 'Please accept the Terms of Service and Privacy Policy.';
    }
    setFieldErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const next = (e: FormEvent) => {
    e.preventDefault();
    setError('');
    if (validateStep(step)) setStep((s) => (s === 1 ? 2 : 3));
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    if (!validateStep(3)) return;
    setLoading(true);
    try {
      const { confirm: _confirm, ...payload } = form;
      const data = await api.post('/public/signup', {
        ...payload,
        registration_number: form.registration_pending ? '' : form.registration_number,
        heard_about: form.heard_about || undefined,
        student_estimate: form.student_estimate ? Number(form.student_estimate) : undefined,
        country: 'Kenya',
      });
      await signIn(data.token, data.user);
      navigate('/app?welcome=1', { replace: true });
    } catch (err: any) {
      // Send the person back to the step that holds the problem field.
      const fields: Record<string, string> = err.fields || {};
      setFieldErrors(fields);
      const stepWith = ([1, 2, 3] as const).find((n) => STEP_FIELDS[n].some((k) => fields[k]));
      if (stepWith) setStep(stepWith);
      else if (/email address already/i.test(err.message)) setStep(3);
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const steps = ['The school', 'Location & contacts', 'Administrator'];

  return (
    <AuthShell
      aside={
        <>
          <h2 className="font-display text-4xl font-semibold leading-tight">Register your school on {BRAND.name}.</h2>
          <p className="mt-4 text-lg text-white/70">The account belongs to your school. If the head teacher or administrator changes, the school’s records stay — administration is simply handed over.</p>
          <ol className="mt-8 space-y-5">
            {[
              ['We verify your school', 'We check the registration details you provide — usually within one working day. You can use everything during your trial meanwhile.'],
              ['You invite your team and board', 'Teachers, the bursar and staff get a personal link. Your Board of Management gets view-only access to the whole school.'],
              ['Parents join automatically', 'Enrol a learner and their parent gets an SMS link to the parent portal.'],
            ].map(([t, d], i) => (
              <li key={t} className="flex gap-3">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-gold-400 text-sm font-bold text-brand-900">{i + 1}</span>
                <div>
                  <p className="font-semibold">{t}</p>
                  <p className="text-sm text-white/65">{d}</p>
                </div>
              </li>
            ))}
          </ol>
          <div className="mt-10 flex flex-wrap gap-x-5 gap-y-2 text-sm text-white/70">
            {[`Free for ${BRAND.trialDays} days`, 'No card required', 'Your data stays yours'].map((t) => (
              <span key={t} className="flex items-center gap-1.5">
                <CheckCircle2 className="h-4 w-4 text-gold-400" /> {t}
              </span>
            ))}
          </div>
        </>
      }
    >
      {config && !config.signup ? (
        <div className="space-y-4">
          <h1 className="font-display text-3xl font-semibold text-ink">Register your school</h1>
          <Notice tone="info">
            {config.preview
              ? 'This is a live demo preview, so new schools can’t be registered here yet. Explore the demo school to see everything the platform does.'
              : 'Self-service registration is closed. Contact us and we’ll set up your school.'}
          </Notice>
          <Link to="/login?demo=1" className="inline-flex h-12 w-full items-center justify-center rounded-lg bg-brand-700 font-semibold text-white hover:bg-brand-800">
            Explore the live demo
          </Link>
          <a href={`mailto:${BRAND.supportEmail}?subject=New school`} className="block text-center text-sm font-semibold text-brand-700">
            Email us to get started
          </a>
        </div>
      ) : (
        <>
          <ol className="mb-8 grid grid-cols-3 gap-2" aria-label="Registration progress">
            {steps.map((label, i) => {
              const n = (i + 1) as 1 | 2 | 3;
              return (
                <li key={label}>
                  <div className={cx('h-1.5 rounded-full', step >= n ? 'bg-brand-600' : 'bg-slate-200')} />
                  <p className={cx('mt-2 text-xs font-semibold', step === n ? 'text-ink' : 'text-muted')}>
                    {step > n && <Check className="mr-1 inline h-3 w-3 text-brand-600" />}
                    {label}
                  </p>
                </li>
              );
            })}
          </ol>

          {plan && (
            <div className="mb-5 flex items-center justify-between rounded-xl border border-brand-200 bg-brand-50 px-4 py-2.5 text-sm">
              <span>
                <span className="font-semibold text-brand-800">{plan.name} plan</span> <span className="text-muted">· {plan.price} {plan.unit}</span>
              </span>
              <span className="text-xs font-semibold text-brand-700">{BRAND.trialDays} days free</span>
            </div>
          )}

          {step === 1 && (
            <form onSubmit={next} className="space-y-4" noValidate>
              <h1 className="font-display text-3xl font-semibold text-ink">Register your school</h1>
              <p className="text-sm text-muted">
                Start with the school’s official details — exactly as registered. Already registered?{' '}
                <Link to="/login" className="font-semibold text-brand-700 hover:underline">Sign in</Link>
              </p>
              <Field label="Official school name" required error={fieldErrors.school_name} hint="As it appears on your registration certificate. Printed on report cards and receipts.">
                <Input value={form.school_name} onChange={set('school_name')} placeholder="e.g. Hillside Junior Academy" autoFocus autoComplete="organization" />
              </Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Type of school">
                  <Select value={form.school_type} onChange={set('school_type')}>
                    {SCHOOL_TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                  </Select>
                </Field>
                <Field label="Ownership" required>
                  <Select value={form.ownership} onChange={set('ownership')}>
                    {OWNERSHIP.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                  </Select>
                </Field>
                <Field label="Curriculum">
                  <Select value={form.curriculum} onChange={set('curriculum')}>
                    {['CBC', '8-4-4', 'IGCSE', 'IB', 'American', 'Other'].map((c) => <option key={c}>{c}</option>)}
                  </Select>
                </Field>
                <Field label="Number of learners">
                  <Input type="number" min={1} value={form.student_estimate} onChange={set('student_estimate')} placeholder="approx." />
                </Field>
              </div>
              <div className="rounded-xl border border-line bg-paper p-4">
                <p className="mb-3 flex items-center gap-2 text-sm font-semibold text-ink"><ShieldCheck className="h-4 w-4 text-brand-600" /> Registration details (used to verify the school)</p>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Ministry of Education registration no." required={!form.registration_pending} error={fieldErrors.registration_number}>
                    <Input value={form.registration_pending ? '' : form.registration_number} onChange={set('registration_number')} disabled={form.registration_pending} placeholder="e.g. MOE/PR/1234/2019" />
                  </Field>
                  <Field label="KNEC centre code" hint="If you present candidates for national exams.">
                    <Input value={form.knec_code} onChange={set('knec_code')} placeholder="optional" />
                  </Field>
                </div>
                <div className="mt-3">
                  <Checkbox label="Our registration is still in progress" description="You can add the number later from School profile." checked={form.registration_pending} onChange={toggle('registration_pending')} />
                </div>
              </div>
              <Field label="Head teacher / principal" required error={fieldErrors.head_teacher_name}>
                <Input value={form.head_teacher_name} onChange={set('head_teacher_name')} placeholder="Full name" />
              </Field>
              {error && <Notice tone="error">{error}</Notice>}
              <Button type="submit" size="lg" className="w-full">Continue</Button>
            </form>
          )}

          {step === 2 && (
            <form onSubmit={next} className="space-y-4" noValidate>
              <button type="button" onClick={() => setStep(1)} className="inline-flex items-center gap-1.5 text-sm text-muted hover:text-ink">
                <ArrowLeft className="h-4 w-4" /> Back
              </button>
              <h1 className="font-display text-3xl font-semibold text-ink">Where is the school?</h1>
              <p className="text-sm text-muted">Use the <strong>school’s own</strong> phone and email — not a personal one — so they stay the same when staff change.</p>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="County" required error={fieldErrors.county}>
                  <Select value={form.county} onChange={set('county')}>
                    <option value="">Choose county</option>
                    {KENYA_COUNTIES.map((c) => <option key={c}>{c}</option>)}
                  </Select>
                </Field>
                <Field label="Sub-county">
                  <Input value={form.sub_county} onChange={set('sub_county')} placeholder="e.g. Westlands" />
                </Field>
              </div>
              <Field label="Physical address" required error={fieldErrors.physical_address} hint="Road, area and nearest landmark. Add a P.O. Box if you have one.">
                <Textarea value={form.physical_address} onChange={set('physical_address')} placeholder="e.g. Off Ngong Road, opposite Junction Mall, P.O. Box 12345-00100" />
              </Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="School phone" required error={fieldErrors.official_phone}>
                  <Input type="tel" value={form.official_phone} onChange={set('official_phone')} placeholder="0712 345 678" />
                </Field>
                <Field label="School email" required error={fieldErrors.official_email}>
                  <Input type="email" value={form.official_email} onChange={set('official_email')} placeholder="info@yourschool.ac.ke" />
                </Field>
              </div>
              <Field label="Website">
                <Input value={form.website} onChange={set('website')} placeholder="https://yourschool.ac.ke (optional)" />
              </Field>
              {error && <Notice tone="error">{error}</Notice>}
              <Button type="submit" size="lg" className="w-full">Continue</Button>
            </form>
          )}

          {step === 3 && (
            <form onSubmit={submit} className="space-y-4" noValidate>
              <button type="button" onClick={() => setStep(2)} className="inline-flex items-center gap-1.5 text-sm text-muted hover:text-ink">
                <ArrowLeft className="h-4 w-4" /> Back
              </button>
              <h1 className="font-display text-3xl font-semibold text-ink">Your administrator account</h1>
              <Notice tone="info">
                This is <strong>your personal login</strong> to manage {form.school_name || 'the school'}. If you move on, administration can be handed to someone else and the school keeps all its records.
              </Notice>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="First name" required error={fieldErrors.first_name}>
                  <Input value={form.first_name} onChange={set('first_name')} autoComplete="given-name" autoFocus />
                </Field>
                <Field label="Last name" required error={fieldErrors.last_name}>
                  <Input value={form.last_name} onChange={set('last_name')} autoComplete="family-name" />
                </Field>
                <Field label="Your role at the school">
                  <Select value={form.registrant_role} onChange={set('registrant_role')}>
                    {REGISTRANT_ROLES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                  </Select>
                </Field>
                <Field label="Your phone" required error={fieldErrors.phone}>
                  <Input type="tel" value={form.phone} onChange={set('phone')} autoComplete="tel" placeholder="0712 345 678" />
                </Field>
              </div>
              <Field label="Your email (you’ll sign in with this)" required error={fieldErrors.email}>
                <Input type="email" value={form.email} onChange={set('email')} autoComplete="email" placeholder="you@yourschool.ac.ke" />
              </Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Create a password" required error={fieldErrors.password}>
                  <PasswordInput value={form.password} onChange={set('password')} autoComplete="new-password" />
                </Field>
                <Field label="Confirm password" required error={fieldErrors.confirm}>
                  <PasswordInput value={form.confirm} onChange={set('confirm')} autoComplete="new-password" />
                </Field>
              </div>
              <ul className="grid gap-1 text-xs sm:grid-cols-3">
                {checks.map((c) => (
                  <li key={c.label} className={cx('flex items-center gap-1.5', c.ok ? 'text-brand-700' : 'text-muted')}>
                    {c.ok ? <CheckCircle2 className="h-3.5 w-3.5" /> : <span className="h-3.5 w-3.5 rounded-full border border-slate-300" />} {c.label}
                  </li>
                ))}
              </ul>
              <Field label="How did you hear about us?">
                <Select value={form.heard_about} onChange={set('heard_about')}>
                  <option value="">Choose one (optional)</option>
                  {HEARD_ABOUT.map((h) => <option key={h}>{h}</option>)}
                </Select>
              </Field>
              <div className="space-y-3 rounded-xl border border-line p-4">
                <div>
                  <Checkbox label={`I confirm I am authorised by ${form.school_name || 'the school'} to register it and manage its records.`} checked={form.authorised} onChange={toggle('authorised')} />
                  {fieldErrors.authorised && <p className="mt-1 text-xs text-rose-600">{fieldErrors.authorised}</p>}
                </div>
                <div>
                  <label className="flex items-start gap-2.5 text-sm text-ink">
                    <input type="checkbox" checked={form.accept_terms} onChange={(e) => toggle('accept_terms')(e.target.checked)} className="mt-0.5 h-4 w-4 accent-brand-600" />
                    <span>
                      I agree to the <Link to="/terms" target="_blank" className="font-semibold text-brand-700 hover:underline">Terms of Service</Link> and{' '}
                      <Link to="/privacy" target="_blank" className="font-semibold text-brand-700 hover:underline">Privacy Policy</Link>.
                    </span>
                  </label>
                  {fieldErrors.accept_terms && <p className="mt-1 text-xs text-rose-600">{fieldErrors.accept_terms}</p>}
                </div>
              </div>
              {error && <Notice tone="error">{error}</Notice>}
              <Button type="submit" size="lg" className="w-full" loading={loading}>Register school</Button>
              <p className="text-center text-xs text-muted">Your school is verified within about one working day. You can start setting up straight away.</p>
            </form>
          )}
        </>
      )}
    </AuthShell>
  );
}

/* ------------------------------------------------------------------ */
/* Public admissions                                                    */
/* ------------------------------------------------------------------ */

export function ApplyPage() {
  const { slug } = useParams();
  const [school, setSchool] = useState<any>(null);
  const [loadError, setLoadError] = useState('');
  const [done, setDone] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [form, setForm] = useState({
    first_name: '',
    last_name: '',
    date_of_birth: '',
    gender: '',
    applying_for: '',
    previous_school: '',
    guardian_name: '',
    guardian_relationship: 'Mother',
    guardian_phone: '',
    guardian_email: '',
    notes: '',
  });
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));

  useEffect(() => {
    api
      .get(`/public/schools/${slug}`)
      .then((d) => setSchool(d.school))
      .catch((e) => setLoadError(e.message));
  }, [slug]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setSending(true);
    try {
      const data = await api.post(`/public/schools/${slug}/applications`, form);
      setDone(data.application_no);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSending(false);
    }
  };

  if (loadError) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-paper p-6 text-center">
        <School className="h-10 w-10 text-muted" />
        <h1 className="mt-4 text-xl font-semibold text-ink">School not found</h1>
        <p className="mt-2 text-sm text-muted">Check the link you were given, or contact the school directly.</p>
        <Link to="/" className="mt-6 text-sm font-semibold text-brand-700">
          Go to {BRAND.name}
        </Link>
      </div>
    );
  }
  if (!school) return <Loading label="Loading admissions form…" className="min-h-screen" />;

  return (
    <div className="min-h-screen bg-paper">
      <header className="bg-brand-800 text-white">
        <div className="mx-auto flex max-w-3xl items-center gap-4 px-5 py-8">
          {school.logo_url ? (
            <img src={school.logo_url} alt="" className="h-14 w-14 rounded-xl bg-white object-contain p-1" />
          ) : (
            <span className="flex h-14 w-14 items-center justify-center rounded-xl bg-white/10">
              <GraduationCap className="h-7 w-7 text-gold-400" />
            </span>
          )}
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-gold-400">Admissions</p>
            <h1 className="font-display text-2xl font-semibold sm:text-3xl">{school.name}</h1>
            {school.motto && <p className="text-sm text-white/70">{school.motto}</p>}
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-3xl px-5 py-10">
        {done ? (
          <div className="rounded-2xl border border-line bg-white p-8 text-center shadow-card">
            <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-brand-700 text-white">
              <Check className="h-7 w-7" />
            </span>
            <h2 className="mt-5 font-display text-2xl font-semibold text-ink">Application received</h2>
            <p className="mt-2 text-muted">
              Your reference number is <strong className="text-ink">{done}</strong>. The school will contact you on the phone number you provided.
            </p>
            {(school.phone || school.email) && (
              <p className="mt-6 text-sm text-muted">
                Questions? {school.phone && <>Call {school.phone}</>} {school.email && <>· <a className="text-brand-700" href={`mailto:${school.email}`}>{school.email}</a></>}
              </p>
            )}
          </div>
        ) : !school.admissions_open ? (
          <Notice tone="warning">{school.name} is not accepting online applications at the moment. Please contact the school office.</Notice>
        ) : (
          <form onSubmit={submit} className="space-y-6">
            <section className="rounded-2xl border border-line bg-white p-6 shadow-card">
              <h2 className="text-base font-semibold text-ink">About the learner</h2>
              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                <Field label="First name" required>
                  <Input value={form.first_name} onChange={set('first_name')} required />
                </Field>
                <Field label="Last name" required>
                  <Input value={form.last_name} onChange={set('last_name')} required />
                </Field>
                <Field label="Date of birth">
                  <Input type="date" value={form.date_of_birth} onChange={set('date_of_birth')} max={new Date().toISOString().slice(0, 10)} />
                </Field>
                <Field label="Gender">
                  <Select value={form.gender} onChange={set('gender')}>
                    <option value="">Select</option>
                    <option value="female">Female</option>
                    <option value="male">Male</option>
                  </Select>
                </Field>
                <Field label="Grade applying for" required>
                  {school.grades?.length ? (
                    <Select value={form.applying_for} onChange={set('applying_for')} required>
                      <option value="">Select a grade</option>
                      {school.grades.map((g: string) => (
                        <option key={g}>{g}</option>
                      ))}
                    </Select>
                  ) : (
                    <Input value={form.applying_for} onChange={set('applying_for')} required placeholder="e.g. Grade 4" />
                  )}
                </Field>
                <Field label="Current / previous school">
                  <Input value={form.previous_school} onChange={set('previous_school')} />
                </Field>
              </div>
            </section>
            <section className="rounded-2xl border border-line bg-white p-6 shadow-card">
              <h2 className="text-base font-semibold text-ink">Parent or guardian</h2>
              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                <Field label="Full name" required>
                  <Input value={form.guardian_name} onChange={set('guardian_name')} required autoComplete="name" />
                </Field>
                <Field label="Relationship">
                  <Select value={form.guardian_relationship} onChange={set('guardian_relationship')}>
                    {['Mother', 'Father', 'Guardian', 'Grandparent', 'Sponsor', 'Other'].map((r) => (
                      <option key={r}>{r}</option>
                    ))}
                  </Select>
                </Field>
                <Field label="Phone number" required>
                  <Input type="tel" value={form.guardian_phone} onChange={set('guardian_phone')} required placeholder="+254 7…" autoComplete="tel" />
                </Field>
                <Field label="Email">
                  <Input type="email" value={form.guardian_email} onChange={set('guardian_email')} autoComplete="email" />
                </Field>
                <Field label="Anything else the school should know?" className="sm:col-span-2">
                  <Textarea value={form.notes} onChange={set('notes')} placeholder="Special needs, siblings at the school, boarding interest…" />
                </Field>
              </div>
            </section>
            {error && <Notice tone="error">{error}</Notice>}
            <div className="flex flex-col-reverse items-center justify-between gap-4 sm:flex-row">
              <p className="flex items-center gap-1.5 text-xs text-muted">
                <Mail className="h-3.5 w-3.5" /> Your details are shared only with {school.name}.
              </p>
              <Button type="submit" size="lg" loading={sending} className="w-full sm:w-auto">
                Submit application
              </Button>
            </div>
          </form>
        )}
        <p className="mt-12 text-center text-xs text-muted">
          Powered by{' '}
          <Link to="/" className="font-semibold text-brand-700">
            {BRAND.name}
          </Link>
        </p>
      </main>
    </div>
  );
}
