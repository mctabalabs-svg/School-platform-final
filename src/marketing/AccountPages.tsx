import { FormEvent, ReactNode, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, Eye, EyeOff, GraduationCap, KeyRound, ShieldCheck, Users } from 'lucide-react';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { BRAND } from '../lib/brand';
import { Button, Field, Input, Loading, Notice, cx } from '../ui';
import { Logo, MarketingLayout } from './MarketingLayout';

function CenteredCard({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col bg-paper">
      <header className="px-5 py-6 sm:px-10">
        <Logo />
      </header>
      <main className="flex flex-1 items-start justify-center px-4 pb-16 sm:items-center">
        <div className="w-full max-w-md rounded-2xl border border-line bg-white p-6 shadow-card sm:p-8">{children}</div>
      </main>
    </div>
  );
}

function PasswordField({ value, onChange, label, autoFocus, error }: { value: string; onChange: (v: string) => void; label: string; autoFocus?: boolean; error?: string }) {
  const [show, setShow] = useState(false);
  return (
    <Field label={label} required error={error}>
      <div className="relative">
        <Input type={show ? 'text' : 'password'} value={value} onChange={(e) => onChange(e.target.value)} autoComplete="new-password" className="pr-10" autoFocus={autoFocus} />
        <button type="button" onClick={() => setShow((s) => !s)} className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1.5 text-muted hover:text-ink" aria-label={show ? 'Hide password' : 'Show password'}>
          {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
        </button>
      </div>
    </Field>
  );
}

const checksFor = (p: string) => [
  { ok: p.length >= 10, label: 'At least 10 characters' },
  { ok: /[A-Za-z]/.test(p) && /\d/.test(p), label: 'Letters and numbers' },
];

/* ------------------------------------------------------------------ */
/* Accept invitation / reset password                                   */
/* ------------------------------------------------------------------ */

export function AcceptInvitePage({ mode }: { mode: 'invite' | 'reset' }) {
  const { token } = useParams();
  const { signIn } = useAuth();
  const navigate = useNavigate();
  const [info, setInfo] = useState<any>(null);
  const [loadError, setLoadError] = useState('');
  const [form, setForm] = useState({ first_name: '', last_name: '', phone: '', password: '', confirm: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api
      .get(`/public/invitations/${token}`)
      .then((d) => {
        setInfo(d);
        setForm((f) => ({ ...f, first_name: d.person.first_name, last_name: d.person.last_name, phone: d.person.phone || '' }));
      })
      .catch((e) => setLoadError(e.message));
  }, [token]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    const checks = checksFor(form.password);
    if (!checks.every((c) => c.ok)) errs.password = 'Use at least 10 characters with letters and numbers.';
    if (form.confirm !== form.password) errs.confirm = 'The passwords don’t match.';
    if (isInvite && (!form.first_name.trim() || !form.last_name.trim())) errs.first_name = 'Enter your name.';
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setSaving(true);
    setError('');
    try {
      const data = await api.post(`/public/invitations/${token}/accept`, {
        password: form.password,
        ...(isInvite ? { first_name: form.first_name, last_name: form.last_name, phone: form.phone || undefined } : {}),
      });
      await signIn(data.token, data.user);
      navigate(isInvite ? '/app?welcome=invite' : '/app', { replace: true });
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  if (loadError) {
    return (
      <CenteredCard>
        <div className="text-center">
          <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-gold-50 text-gold-600">
            <KeyRound className="h-6 w-6" />
          </span>
          <h1 className="mt-4 text-xl font-semibold text-ink">This link can’t be used</h1>
          <p className="mt-2 text-sm text-muted">{loadError}</p>
          <div className="mt-6 flex flex-col gap-2">
            <Link to="/login" className="inline-flex h-11 items-center justify-center rounded-lg bg-brand-700 font-semibold text-white hover:bg-brand-800">
              Go to sign in
            </Link>
            <Link to="/forgot-password" className="text-sm font-semibold text-brand-700">
              Need a new password link?
            </Link>
          </div>
        </div>
      </CenteredCard>
    );
  }
  if (!info) return <Loading label="Checking your link…" className="min-h-screen" />;

  const isInvite = mode === 'invite' && info.purpose === 'invite';
  const p = info.person;
  const checks = checksFor(form.password);
  const signInWith = [p.email, p.phone].filter(Boolean).join(' or ');

  return (
    <CenteredCard>
      <div className="mb-6 flex items-center gap-3">
        {info.school.logo_url ? (
          <img src={info.school.logo_url} alt="" className="h-12 w-12 rounded-xl object-contain ring-1 ring-line" />
        ) : (
          <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-brand-800">
            <GraduationCap className="h-6 w-6 text-gold-400" />
          </span>
        )}
        <div className="min-w-0">
          <p className="truncate font-semibold text-ink">{info.school.name}</p>
          {info.school.motto && <p className="truncate text-xs text-muted">{info.school.motto}</p>}
        </div>
      </div>

      {isInvite ? (
        <>
          <h1 className="font-display text-2xl font-semibold text-ink">Welcome, {p.first_name}</h1>
          <p className="mt-2 text-sm text-muted">
            {p.role === 'parent'
              ? info.children?.length
                ? `Set up your parent portal to follow ${info.children.join(' and ')}’s fees, results, attendance and homework.`
                : 'Set up your parent portal to follow your child’s fees, results, attendance and homework.'
              : `${info.invited_by ? `${info.invited_by} has invited you` : 'You’ve been invited'} to join ${info.school.name} as ${p.role_name}.`}
          </p>
        </>
      ) : (
        <>
          <h1 className="font-display text-2xl font-semibold text-ink">Choose a new password</h1>
          <p className="mt-2 text-sm text-muted">For your {info.school.name} account ({signInWith}).</p>
        </>
      )}

      <form onSubmit={submit} className="mt-6 space-y-4" noValidate>
        {isInvite && (
          <>
            <div className="grid grid-cols-2 gap-3">
              <Field label="First name" required error={errors.first_name}>
                <Input value={form.first_name} onChange={(e) => setForm({ ...form, first_name: e.target.value })} autoComplete="given-name" />
              </Field>
              <Field label="Last name" required>
                <Input value={form.last_name} onChange={(e) => setForm({ ...form, last_name: e.target.value })} autoComplete="family-name" />
              </Field>
            </div>
            <Field label="Phone number" hint="Lets you sign in with your phone and receive school notices.">
              <Input type="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} autoComplete="tel" placeholder="0712 345 678" />
            </Field>
          </>
        )}
        <PasswordField label={isInvite ? 'Create a password' : 'New password'} value={form.password} onChange={(v) => setForm({ ...form, password: v })} error={errors.password} autoFocus={!isInvite} />
        <ul className="grid gap-1 text-xs">
          {checks.map((c) => (
            <li key={c.label} className={cx('flex items-center gap-1.5', c.ok ? 'text-brand-700' : 'text-muted')}>
              {c.ok ? <CheckCircle2 className="h-3.5 w-3.5" /> : <span className="h-3.5 w-3.5 rounded-full border border-slate-300" />} {c.label}
            </li>
          ))}
        </ul>
        <PasswordField label="Confirm password" value={form.confirm} onChange={(v) => setForm({ ...form, confirm: v })} error={errors.confirm} />
        {error && <Notice tone="error">{error}</Notice>}
        <Button type="submit" size="lg" className="w-full" loading={saving}>
          {isInvite ? 'Create my account' : 'Save new password'}
        </Button>
        {isInvite && signInWith && <p className="text-center text-xs text-muted">From now on, sign in with {signInWith}.</p>}
      </form>
      <p className="mt-6 flex items-center justify-center gap-1.5 text-[11px] text-muted">
        <ShieldCheck className="h-3.5 w-3.5" /> This link is personal and works once.
      </p>
    </CenteredCard>
  );
}

/* ------------------------------------------------------------------ */
/* Forgot password                                                      */
/* ------------------------------------------------------------------ */

export function ForgotPasswordPage() {
  const [identifier, setIdentifier] = useState('');
  const [result, setResult] = useState<{ message: string; delivery_available: boolean } | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setSending(true);
    setError('');
    try {
      setResult(await api.post('/public/forgot-password', { identifier }));
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSending(false);
    }
  };
  return (
    <CenteredCard>
      <Link to="/login" className="mb-6 inline-flex items-center gap-1.5 text-sm text-muted hover:text-ink">
        <ArrowLeft className="h-4 w-4" /> Back to sign in
      </Link>
      <h1 className="font-display text-2xl font-semibold text-ink">Reset your password</h1>
      {result ? (
        <div className="mt-5 space-y-4">
          <Notice tone={result.delivery_available ? 'success' : 'info'}>{result.message}</Notice>
          {!result.delivery_available && (
            <div className="rounded-xl border border-line bg-paper p-4 text-sm text-muted">
              <p className="flex items-center gap-2 font-semibold text-ink">
                <Users className="h-4 w-4 text-brand-600" /> Ask your school
              </p>
              <p className="mt-1">An administrator can open <strong>Settings → Users &amp; access</strong> and send you a reset link by SMS, email or WhatsApp.</p>
            </div>
          )}
          <Link to="/login" className="inline-flex h-11 w-full items-center justify-center rounded-lg bg-brand-700 font-semibold text-white hover:bg-brand-800">
            Return to sign in
          </Link>
        </div>
      ) : (
        <form onSubmit={submit} className="mt-5 space-y-4">
          <p className="text-sm text-muted">Enter the email or phone number you sign in with. We’ll send you a link to choose a new password.</p>
          <Field label="Email or phone number">
            <Input value={identifier} onChange={(e) => setIdentifier(e.target.value)} required autoFocus autoComplete="username" placeholder="you@school.ac.ke or 0712 345 678" />
          </Field>
          {error && <Notice tone="error">{error}</Notice>}
          <Button type="submit" size="lg" className="w-full" loading={sending}>
            Send reset link
          </Button>
        </form>
      )}
    </CenteredCard>
  );
}

/* ------------------------------------------------------------------ */
/* Legal                                                                */
/* ------------------------------------------------------------------ */

function LegalPage({ title, updated, sections }: { title: string; updated: string; sections: Array<[string, string[]]> }) {
  return (
    <MarketingLayout>
      <article className="mx-auto max-w-3xl px-4 pb-20 pt-28 sm:px-6">
        <h1 className="font-display text-4xl font-semibold text-ink">{title}</h1>
        <p className="mt-2 text-sm text-muted">Last updated {updated}</p>
        <div className="mt-10 space-y-8">
          {sections.map(([heading, paragraphs]) => (
            <section key={heading}>
              <h2 className="text-lg font-semibold text-ink">{heading}</h2>
              {paragraphs.map((p, i) => (
                <p key={i} className="mt-3 leading-relaxed text-ink/80">
                  {p}
                </p>
              ))}
            </section>
          ))}
        </div>
        <p className="mt-12 rounded-xl bg-paper p-4 text-sm text-muted">
          Questions? Contact <a href={`mailto:${BRAND.supportEmail}`} className="font-semibold text-brand-700">{BRAND.supportEmail}</a>.
        </p>
      </article>
    </MarketingLayout>
  );
}

export function TermsPage() {
  return (
    <LegalPage
      title="Terms of Service"
      updated="December 2026"
      sections={[
        ['1. Who these terms apply to', [`These terms govern the use of ${BRAND.name} by schools (“the School”), the people the School invites (staff, parents, guardians and learners), and visitors to our website. By creating a school workspace you confirm that you are authorised to act for that School.`]],
        ['2. The service', [`${BRAND.name} provides software for managing admissions, learner records, attendance, assessment, fees, communication and related school operations. Each School’s records are kept in a separate, isolated workspace.`]],
        ['3. Free trial and plans', [`New schools receive a free trial of ${BRAND.trialDays} days. To continue afterwards, the School chooses a paid plan. Prices are charged per enrolled learner per term unless agreed otherwise in writing.`]],
        ['4. The School’s responsibilities', ['The School is responsible for the accuracy of the information it enters, for deciding who receives access and with which role, and for obtaining any consents required to process learners’ and parents’ personal data.', 'Accounts are personal. Users must keep their passwords confidential and tell the School promptly if they suspect misuse.']],
        ['5. Acceptable use', ['The service may not be used to break the law, to send unsolicited marketing, to upload malicious code, or to access another School’s data.']],
        ['6. Payments made through the service', ['Fee payments made by parents (for example by M-Pesa) are paid to the School. The School remains responsible for its fees, refunds and receipts.']],
        ['7. Your data', ['The School owns its data. We process it only to provide the service, as described in our Privacy Policy. On request at the end of a subscription we will provide an export of the School’s records.']],
        ['8. Availability and changes', ['We work to keep the service available and secure, but cannot guarantee uninterrupted operation. We may improve or change features; material changes to these terms will be communicated to School administrators in advance.']],
        ['9. Liability', ['To the extent permitted by law, our liability for any claim relating to the service is limited to the fees paid by the School in the twelve months before the claim.']],
        ['10. Governing law', ['These terms are governed by the laws of Kenya.']],
      ]}
    />
  );
}

export function PrivacyPage() {
  return (
    <LegalPage
      title="Privacy Policy"
      updated="December 2026"
      sections={[
        ['Our role', [`Schools decide what personal data to record about learners, parents and staff, and why. For that data the School is the data controller and ${BRAND.name} acts as its data processor. We process data in line with the Kenya Data Protection Act, 2019 and other applicable law.`]],
        ['What we process', ['Account details (names, email addresses, phone numbers, roles); learner records entered by the School (such as class, attendance, assessment results, fee balances and, where the School records them, health and welfare notes); payment references; and technical logs such as sign-in times and IP addresses used for security.']],
        ['How we use it', ['Only to provide the service to the School: to show each person the information their role allows, to send invitations, notices and receipts by email or SMS on the School’s behalf, to process payments the School has enabled, and to keep the service secure.', 'We do not sell personal data and we do not use learner data for advertising.']],
        ['Who can see it', ['Access inside a School is controlled by role: for example, parents see only their own children, and teachers see their own classes. Our staff access School data only when needed to support the School or keep the service running. Service providers (hosting, email and SMS delivery, payment processing) process data only on our instructions.']],
        ['Security', ['Each School’s data is held in an isolated database schema. Passwords are stored as one-way hashes, invitation and reset links are single-use and expire, and important actions are written to an audit log the School can review.']],
        ['Retention and your rights', ['Schools decide how long to keep records. Parents, learners and staff who wish to access, correct or delete their information should contact their School, which can action the request; we will assist the School as required.']],
        ['Contact', [`For privacy questions about the service, contact ${BRAND.supportEmail}.`]],
      ]}
    />
  );
}
