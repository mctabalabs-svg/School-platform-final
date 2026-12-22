import { FormEvent, ReactNode, useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Building2, Check, CheckCircle2, Eye, EyeOff, GraduationCap, Mail, School } from 'lucide-react';
import { api } from '../lib/api';
import { usePublicConfig } from '../lib/useApi';
import { useAuth } from '../lib/auth';
import { BRAND } from '../lib/brand';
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
      const data = await api.post('/auth/login', { ...creds, school_id: schoolId });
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
            <Field label="Email address">
              <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required autoFocus />
            </Field>
            <Field label="Password">
              <PasswordInput value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required />
            </Field>
            {error && <Notice tone="error">{error}</Notice>}
            <Button type="submit" size="lg" className="w-full" loading={loading}>
              Sign in
            </Button>
            <p className="text-center text-xs text-muted">Forgot your password? Ask your school office to reset it — they can issue a temporary one instantly.</p>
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

export function SignupPage() {
  const { signIn } = useAuth();
  const config = usePublicConfig();
  const navigate = useNavigate();
  const [step, setStep] = useState<1 | 2>(1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [form, setForm] = useState({
    school_name: '',
    school_type: 'mixed',
    curriculum: 'CBC',
    county: '',
    student_estimate: '',
    first_name: '',
    last_name: '',
    email: '',
    phone: '',
    password: '',
    accept_terms: false,
  });
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const strength = [form.password.length >= 10, /[A-Za-z]/.test(form.password) && /\d/.test(form.password), /[^A-Za-z0-9]/.test(form.password) || form.password.length >= 14];

  const next = (e: FormEvent) => {
    e.preventDefault();
    setError('');
    if (!form.school_name.trim()) return setError('Enter your school’s name.');
    setStep(2);
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    if (!form.accept_terms) return setError('Please accept the terms to continue.');
    setLoading(true);
    try {
      const data = await api.post('/public/signup', {
        ...form,
        student_estimate: form.student_estimate ? Number(form.student_estimate) : undefined,
        country: 'Kenya',
      });
      await signIn(data.token, data.user);
      navigate('/app?welcome=1', { replace: true });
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
          <h2 className="font-display text-4xl font-semibold leading-tight">Your school, organised — starting today.</h2>
          <p className="mt-4 text-lg text-white/70">We’ll create your workspace with terms, subjects and a bell schedule already set up, so you can start adding classes straight away.</p>
          <div className="mt-8 space-y-4">
            {[
              ['Free for ' + BRAND.trialDays + ' days', 'Every feature, no card required.'],
              ['Private by design', 'Your school gets its own isolated database.'],
              ['Help when you need it', 'Onboarding support from our team.'],
            ].map(([t, d]) => (
              <div key={t} className="flex gap-3">
                <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-gold-400" />
                <div>
                  <p className="font-semibold">{t}</p>
                  <p className="text-sm text-white/65">{d}</p>
                </div>
              </div>
            ))}
          </div>
        </>
      }
    >
      <div className="mb-6 flex items-center gap-2 text-xs font-semibold">
        {[1, 2].map((n) => (
          <div key={n} className="flex items-center gap-2">
            <span className={cx('flex h-6 w-6 items-center justify-center rounded-full', step >= n ? 'bg-brand-700 text-white' : 'bg-slate-100 text-muted')}>
              {step > n ? <Check className="h-3.5 w-3.5" /> : n}
            </span>
            <span className={step >= n ? 'text-ink' : 'text-muted'}>{n === 1 ? 'Your school' : 'Your account'}</span>
            {n === 1 && <span className="mx-1 h-px w-8 bg-line" />}
          </div>
        ))}
      </div>

      {config && !config.signup ? (
        <div className="space-y-4">
          <h1 className="font-display text-3xl font-semibold text-ink">Create your school</h1>
          <Notice tone="info">
            {config.preview
              ? 'This is a live demo preview, so new schools can’t be created here yet. Explore the demo school to see everything the platform does.'
              : 'Self-service sign-up is closed. Contact us and we’ll set up your school.'}
          </Notice>
          <Link to="/login?demo=1" className="inline-flex h-12 w-full items-center justify-center rounded-lg bg-brand-700 font-semibold text-white hover:bg-brand-800">Explore the live demo</Link>
          <a href={`mailto:${BRAND.supportEmail}?subject=New school`} className="block text-center text-sm font-semibold text-brand-700">Email us to get started</a>
        </div>
      ) : step === 1 ? (
        <form onSubmit={next} className="space-y-4">
          <h1 className="font-display text-3xl font-semibold text-ink">Create your school</h1>
          <p className="text-sm text-muted">
            Already registered?{' '}
            <Link to="/login" className="font-semibold text-brand-700 hover:underline">
              Sign in
            </Link>
          </p>
          <Field label="School name" required>
            <Input value={form.school_name} onChange={set('school_name')} placeholder="e.g. Hillside Junior Academy" autoFocus required autoComplete="organization" />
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
            <Field label="Number of learners">
              <Input type="number" min={1} value={form.student_estimate} onChange={set('student_estimate')} placeholder="approx." />
            </Field>
          </div>
          {error && <Notice tone="error">{error}</Notice>}
          <Button type="submit" size="lg" className="w-full">
            Continue
          </Button>
        </form>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          <button type="button" onClick={() => setStep(1)} className="inline-flex items-center gap-1.5 text-sm text-muted hover:text-ink">
            <ArrowLeft className="h-4 w-4" /> {form.school_name}
          </button>
          <h1 className="font-display text-3xl font-semibold text-ink">Your administrator account</h1>
          <p className="text-sm text-muted">You’ll be the first administrator. You can invite colleagues once you’re in.</p>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="First name" required>
              <Input value={form.first_name} onChange={set('first_name')} required autoComplete="given-name" autoFocus />
            </Field>
            <Field label="Last name" required>
              <Input value={form.last_name} onChange={set('last_name')} required autoComplete="family-name" />
            </Field>
          </div>
          <Field label="Work email" required>
            <Input type="email" value={form.email} onChange={set('email')} required autoComplete="email" />
          </Field>
          <Field label="Phone number" required>
            <Input type="tel" value={form.phone} onChange={set('phone')} required placeholder="+254 7…" autoComplete="tel" />
          </Field>
          <Field label="Password" required hint="At least 10 characters, with letters and numbers.">
            <PasswordInput value={form.password} onChange={set('password')} required autoComplete="new-password" minLength={10} />
          </Field>
          {form.password && (
            <div className="flex gap-1" aria-hidden>
              {strength.map((ok, i) => (
                <span key={i} className={cx('h-1 flex-1 rounded-full', ok ? 'bg-brand-500' : 'bg-slate-200')} />
              ))}
            </div>
          )}
          <label className="flex items-start gap-2.5 text-sm text-muted">
            <input type="checkbox" checked={form.accept_terms} onChange={(e) => setForm((f) => ({ ...f, accept_terms: e.target.checked }))} className="mt-0.5 h-4 w-4 accent-brand-600" />
            <span>I agree to the terms of service and confirm I am authorised to manage this school’s records.</span>
          </label>
          {error && <Notice tone="error">{error}</Notice>}
          <Button type="submit" size="lg" className="w-full" loading={loading}>
            Create my school
          </Button>
        </form>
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
