import { FormEvent, ReactNode, useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Building2, Check, CheckCircle2, Eye, EyeOff, GraduationCap, Mail, School } from 'lucide-react';
import { api } from '../lib/api';
import { usePublicConfig } from '../lib/useApi';
import { useAuth } from '../lib/auth';
import { BRAND, PLANS } from '../lib/brand';
import { Button, Field, Input, Loading, Notice, Select, Textarea, cx } from '../ui';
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
  { role: 'Teacher', email: 'e.vance@greenfield.edu', password: 'Teacher@2026!', note: 'Registers, marks, timetable' },
  { role: 'Bursar', email: 'bursar@greenfield.edu', password: 'Finance@2026!', note: 'Fees, receipts, expenses' },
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
    first_name: '',
    last_name: '',
    registrant_role: 'principal',
    email: '',
    phone: '',
    school_name: '',
    school_type: 'mixed',
    curriculum: 'CBC',
    county: '',
    student_estimate: '',
    heard_about: '',
    password: '',
    confirm: '',
    accept_terms: false,
  });
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => {
    setForm((f) => ({ ...f, [k]: e.target.value }));
    setFieldErrors((errs) => ({ ...errs, [k]: '' }));
  };
  const checks = passwordChecks(form.password);

  const validateStep = (n: 1 | 2 | 3) => {
    const errs: Record<string, string> = {};
    if (n === 1) {
      if (!form.first_name.trim()) errs.first_name = 'Enter your first name.';
      if (!form.last_name.trim()) errs.last_name = 'Enter your last name.';
      if (!EMAIL_RE.test(form.email.trim())) errs.email = 'Enter a valid email address.';
      if (!PHONE_RE.test(form.phone.trim())) errs.phone = 'Enter a valid phone number, e.g. 0712 345 678.';
    }
    if (n === 2) {
      if (form.school_name.trim().length < 3) errs.school_name = 'Enter your school’s full name.';
    }
    if (n === 3) {
      if (!checks[0].ok || !checks[1].ok) errs.password = 'Use at least 10 characters with letters and numbers.';
      if (form.confirm !== form.password) errs.confirm = 'The passwords don’t match.';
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
      if (['first_name', 'last_name', 'email', 'phone'].some((k) => fields[k]) || /email/i.test(err.message)) setStep(1);
      else if (['school_name', 'county', 'student_estimate'].some((k) => fields[k])) setStep(2);
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const steps = ['About you', 'Your school', 'Secure account'];

  return (
    <AuthShell
      aside={
        <>
          <h2 className="font-display text-4xl font-semibold leading-tight">Your school, organised — starting today.</h2>
          <p className="mt-4 text-lg text-white/70">Set up takes minutes. Here’s what happens after you sign up:</p>
          <ol className="mt-8 space-y-5">
            {[
              ['We build your workspace', 'Terms, subjects and a bell schedule are ready the moment you sign in.'],
              ['You invite your team', 'Send teachers, the bursar and staff a personal link — each sees only what their role needs.'],
              ['Parents join automatically', 'Enrol a learner and their parent gets an SMS or email link to the parent portal.'],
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
          <h1 className="font-display text-3xl font-semibold text-ink">Create your school</h1>
          <Notice tone="info">
            {config.preview
              ? 'This is a live demo preview, so new schools can’t be created here yet. Explore the demo school to see everything the platform does.'
              : 'Self-service sign-up is closed. Contact us and we’ll set up your school.'}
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
          <ol className="mb-8 grid grid-cols-3 gap-2" aria-label="Sign-up progress">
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
              <h1 className="font-display text-3xl font-semibold text-ink">Start your free trial</h1>
              <p className="text-sm text-muted">
                Already have an account?{' '}
                <Link to="/login" className="font-semibold text-brand-700 hover:underline">
                  Sign in
                </Link>
              </p>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="First name" required error={fieldErrors.first_name}>
                  <Input value={form.first_name} onChange={set('first_name')} autoComplete="given-name" autoFocus />
                </Field>
                <Field label="Last name" required error={fieldErrors.last_name}>
                  <Input value={form.last_name} onChange={set('last_name')} autoComplete="family-name" />
                </Field>
              </div>
              <Field label="Your role at the school">
                <Select value={form.registrant_role} onChange={set('registrant_role')}>
                  {REGISTRANT_ROLES.map(([v, l]) => (
                    <option key={v} value={v}>
                      {l}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Work email" required error={fieldErrors.email} hint="You’ll sign in with this. We’ll send setup tips here.">
                <Input type="email" value={form.email} onChange={set('email')} autoComplete="email" placeholder="you@yourschool.ac.ke" />
              </Field>
              <Field label="Phone number" required error={fieldErrors.phone}>
                <Input type="tel" value={form.phone} onChange={set('phone')} autoComplete="tel" placeholder="0712 345 678" />
              </Field>
              {error && <Notice tone="error">{error}</Notice>}
              <Button type="submit" size="lg" className="w-full">
                Continue
              </Button>
            </form>
          )}

          {step === 2 && (
            <form onSubmit={next} className="space-y-4" noValidate>
              <button type="button" onClick={() => setStep(1)} className="inline-flex items-center gap-1.5 text-sm text-muted hover:text-ink">
                <ArrowLeft className="h-4 w-4" /> Back
              </button>
              <h1 className="font-display text-3xl font-semibold text-ink">Tell us about your school</h1>
              <Field label="School name" required error={fieldErrors.school_name} hint="As it should appear on report cards and receipts.">
                <Input value={form.school_name} onChange={set('school_name')} placeholder="e.g. Hillside Junior Academy" autoFocus autoComplete="organization" />
              </Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Type of school">
                  <Select value={form.school_type} onChange={set('school_type')}>
                    {SCHOOL_TYPES.map(([v, l]) => (
                      <option key={v} value={v}>
                        {l}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Curriculum">
                  <Select value={form.curriculum} onChange={set('curriculum')}>
                    {['CBC', '8-4-4', 'IGCSE', 'IB', 'American', 'Other'].map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </Select>
                </Field>
                <Field label="County / city">
                  <Input value={form.county} onChange={set('county')} placeholder="e.g. Nairobi" />
                </Field>
                <Field label="Number of learners" error={fieldErrors.student_estimate}>
                  <Input type="number" min={1} value={form.student_estimate} onChange={set('student_estimate')} placeholder="approx." />
                </Field>
              </div>
              <Field label="How did you hear about us?">
                <Select value={form.heard_about} onChange={set('heard_about')}>
                  <option value="">Choose one (optional)</option>
                  {HEARD_ABOUT.map((h) => (
                    <option key={h}>{h}</option>
                  ))}
                </Select>
              </Field>
              {error && <Notice tone="error">{error}</Notice>}
              <Button type="submit" size="lg" className="w-full">
                Continue
              </Button>
            </form>
          )}

          {step === 3 && (
            <form onSubmit={submit} className="space-y-4" noValidate>
              <button type="button" onClick={() => setStep(2)} className="inline-flex items-center gap-1.5 text-sm text-muted hover:text-ink">
                <ArrowLeft className="h-4 w-4" /> Back
              </button>
              <h1 className="font-display text-3xl font-semibold text-ink">Secure your account</h1>
              <p className="text-sm text-muted">
                You’ll be the administrator for <strong className="text-ink">{form.school_name}</strong>, signing in as <strong className="text-ink">{form.email}</strong>.
              </p>
              <Field label="Create a password" required error={fieldErrors.password}>
                <PasswordInput value={form.password} onChange={set('password')} autoComplete="new-password" autoFocus />
              </Field>
              <ul className="grid gap-1 text-xs">
                {checks.map((c) => (
                  <li key={c.label} className={cx('flex items-center gap-1.5', c.ok ? 'text-brand-700' : 'text-muted')}>
                    {c.ok ? <CheckCircle2 className="h-3.5 w-3.5" /> : <span className="h-3.5 w-3.5 rounded-full border border-slate-300" />} {c.label}
                  </li>
                ))}
              </ul>
              <Field label="Confirm password" required error={fieldErrors.confirm}>
                <PasswordInput value={form.confirm} onChange={set('confirm')} autoComplete="new-password" />
              </Field>
              <div>
                <label className="flex items-start gap-2.5 text-sm text-muted">
                  <input
                    type="checkbox"
                    checked={form.accept_terms}
                    onChange={(e) => {
                      setForm((f) => ({ ...f, accept_terms: e.target.checked }));
                      setFieldErrors((errs) => ({ ...errs, accept_terms: '' }));
                    }}
                    className="mt-0.5 h-4 w-4 accent-brand-600"
                  />
                  <span>
                    I agree to the{' '}
                    <Link to="/terms" target="_blank" className="font-semibold text-brand-700 hover:underline">
                      Terms of Service
                    </Link>{' '}
                    and{' '}
                    <Link to="/privacy" target="_blank" className="font-semibold text-brand-700 hover:underline">
                      Privacy Policy
                    </Link>
                    , and confirm I’m authorised to manage this school’s records.
                  </span>
                </label>
                {fieldErrors.accept_terms && <p className="mt-1 text-xs text-rose-600">{fieldErrors.accept_terms}</p>}
              </div>
              {error && <Notice tone="error">{error}</Notice>}
              <Button type="submit" size="lg" className="w-full" loading={loading}>
                Create my school
              </Button>
              <p className="text-center text-xs text-muted">Takes about 10 seconds. You can change any of these details later.</p>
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
