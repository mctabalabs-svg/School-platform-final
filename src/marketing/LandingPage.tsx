import { FormEvent, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  BarChart3,
  BookOpen,
  Bus,
  CalendarDays,
  Check,
  ChevronDown,
  ClipboardCheck,
  FileSpreadsheet,
  GraduationCap,
  HeartPulse,
  Lock,
  MessageSquare,
  ShieldCheck,
  Smartphone,
  Sparkles,
  UserPlus,
  Users,
  Wallet,
} from 'lucide-react';
import { MarketingLayout } from './MarketingLayout';
import { BRAND, PLANS } from '../lib/brand';
import { api } from '../lib/api';
import { Button, Field, Input, LinkButton, Notice, Textarea, cx } from '../ui';

export function LandingPage() {
  return (
    <MarketingLayout dark>
      <Hero />
      <ProofStrip />
      <Features />
      <Portals />
      <Spotlight />
      <HowItWorks />
      <Security />
      <Pricing />
      <Faq />
      <DemoRequest />
      <FinalCta />
    </MarketingLayout>
  );
}

/* ------------------------------------------------------------------ */

function Hero() {
  return (
    <section className="hero-glow relative overflow-hidden pt-16 text-white">
      <div className="grid-lines absolute inset-0 opacity-60" aria-hidden />
      <div className="relative mx-auto grid max-w-7xl items-center gap-12 px-4 pb-20 pt-14 sm:px-6 lg:grid-cols-[1.05fr_1fr] lg:px-8 lg:pb-28 lg:pt-20">
        <div className="animate-rise">
          <div className="mb-6 inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/[0.06] px-3 py-1.5 text-xs font-medium text-white/85">
            <Sparkles className="h-3.5 w-3.5 text-gold-400" />
            CBC-ready · M-Pesa built in · Free {BRAND.trialDays}-day trial
          </div>
          <h1 className="font-display text-4xl font-semibold leading-[1.08] sm:text-5xl lg:text-[3.6rem]">
            Run your whole school <span className="text-gold-400">from one place.</span>
          </h1>
          <p className="mt-6 max-w-xl text-lg leading-relaxed text-white/75">
            Admissions, attendance, timetables, CBC report cards, fee collection by M-Pesa and a parent portal — in one secure workspace your
            staff will actually enjoy using.
          </p>
          <div className="mt-9 flex flex-col gap-3 sm:flex-row">
            <LinkButton to="/signup" variant="gold" size="lg" className="group">
              Start your free trial
              <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
            </LinkButton>
            <LinkButton to="/login?demo=1" size="lg" className="border border-white/20 bg-white/[0.06] text-white hover:bg-white/[0.12]">
              Explore the live demo
            </LinkButton>
          </div>
          <ul className="mt-8 flex flex-wrap gap-x-6 gap-y-2 text-sm text-white/70">
            {['No card required', 'Set up in an afternoon', 'Import from Excel'].map((t) => (
              <li key={t} className="flex items-center gap-1.5">
                <Check className="h-4 w-4 text-gold-400" /> {t}
              </li>
            ))}
          </ul>
        </div>
        <ProductPreview />
      </div>
    </section>
  );
}

/** Static, illustrative preview of the dashboard (not live data). */
function ProductPreview() {
  const bars = [62, 74, 70, 81, 77, 88, 92, 85, 90, 95];
  return (
    <div className="animate-rise relative mx-auto w-full max-w-xl lg:max-w-none" style={{ animationDelay: '120ms' }} aria-hidden>
      <div className="absolute -inset-6 rounded-[32px] bg-gold-400/10 blur-2xl" />
      <div className="relative rounded-2xl border border-white/15 bg-white p-4 text-ink shadow-2xl sm:p-5">
        <div className="mb-4 flex items-center justify-between">
          <div>
            <p className="text-[11px] font-medium text-muted">Good morning, Principal</p>
            <p className="font-display text-lg font-semibold">Greenfield Academy</p>
          </div>
          <span className="rounded-full bg-brand-50 px-2.5 py-1 text-[11px] font-semibold text-brand-700">Term 3 · Week 6</span>
        </div>
        <div className="grid grid-cols-3 gap-2.5">
          {[
            ['Learners', '1,248', 'text-ink'],
            ['Present today', '96.4%', 'text-brand-700'],
            ['Fees collected', '82%', 'text-gold-600'],
          ].map(([k, v, c]) => (
            <div key={k} className="rounded-xl border border-line p-3">
              <p className="text-[10px] text-muted">{k}</p>
              <p className={cx('mt-1 text-lg font-semibold tabular-nums', c)}>{v}</p>
            </div>
          ))}
        </div>
        <div className="mt-3 rounded-xl border border-line p-3">
          <div className="mb-2 flex items-center justify-between text-[11px]">
            <span className="font-semibold">Fee collections</span>
            <span className="text-muted">Last 10 weeks</span>
          </div>
          <div className="flex h-24 items-end gap-[3px]">
            {bars.map((h, i) => (
              <div key={i} className={cx('flex-1 rounded-t-[4px]', i === bars.length - 1 ? 'bg-brand-700' : 'bg-brand-400')} style={{ height: `${h}%` }} />
            ))}
          </div>
        </div>
        <div className="mt-3 grid grid-cols-2 gap-2.5">
          <div className="flex items-center gap-2.5 rounded-xl border border-line p-3">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-50 text-brand-600"><Smartphone className="h-4 w-4" /></span>
            <div className="min-w-0">
              <p className="truncate text-[11px] font-semibold">M-Pesa received</p>
              <p className="truncate text-[10px] text-muted">KES 12,500 · Grade 7 East</p>
            </div>
          </div>
          <div className="flex items-center gap-2.5 rounded-xl border border-line p-3">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-gold-50 text-gold-600"><ClipboardCheck className="h-4 w-4" /></span>
            <div className="min-w-0">
              <p className="truncate text-[11px] font-semibold">Registers done</p>
              <p className="truncate text-[10px] text-muted">24 of 26 classes</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function ProofStrip() {
  const items = [
    ['16+', 'modules in one subscription'],
    ['4', 'portals: leadership, staff, parents, learners'],
    ['1-click', 'termly billing for every learner'],
    ['100%', 'of each school’s data isolated'],
  ];
  return (
    <section className="border-b border-line bg-white">
      <div className="mx-auto grid max-w-7xl grid-cols-2 gap-6 px-4 py-10 sm:px-6 md:grid-cols-4 lg:px-8">
        {items.map(([k, v]) => (
          <div key={v}>
            <p className="font-display text-3xl font-semibold text-brand-800">{k}</p>
            <p className="mt-1 text-sm text-muted">{v}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

const FEATURES = [
  { icon: UserPlus, title: 'Admissions & enrolment', text: 'A public application form for your school, a review pipeline, and one-click enrolment that creates the learner and guardian.' },
  { icon: GraduationCap, title: 'Learner records', text: 'Complete profiles: UPI/NEMIS numbers, guardians, medical notes, boarding, transport and full history in one place.' },
  { icon: ClipboardCheck, title: 'Attendance', text: 'Fast class registers on any phone, a live school-wide view of which registers are done, and absence trends.' },
  { icon: CalendarDays, title: 'Timetables', text: 'Build class timetables with automatic teacher and room clash detection. Teachers and learners see their own week.' },
  { icon: FileSpreadsheet, title: 'Gradebook & report cards', text: 'Weighted assessments, CBC ratings (EE/ME/AE/BE), class broadsheets with positions and printable report cards.' },
  { icon: Wallet, title: 'Fees & finance', text: 'Fee structures, bulk invoicing, receipts for cash, bank and M-Pesa, statements, defaulter lists and expenses.' },
  { icon: MessageSquare, title: 'Communication', text: 'Announcements to staff, parents or learners and bulk SMS to a class, all parents or fee defaulters.' },
  { icon: Users, title: 'Staff & invitations', text: 'Invite colleagues with a personal link — no passwords to hand out. A staff register with TSC numbers, contracts and role-based access.' },
  { icon: BookOpen, title: 'Library', text: 'Catalogue, issue and return books, track who has what and calculate overdue fines automatically.' },
  { icon: Bus, title: 'Transport & boarding', text: 'Routes, vehicles, drivers and stops; dormitories, capacity and allocations for boarding schools.' },
  { icon: HeartPulse, title: 'Welfare', text: 'Discipline records and clinic visits, with allergies and medical notes visible to the people who need them.' },
  { icon: BarChart3, title: 'Insights', text: 'Dashboards for enrolment, attendance, performance and collections — so leadership can act early.' },
];

function Features() {
  return (
    <section id="features" className="scroll-mt-20 py-20 sm:py-28">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="max-w-2xl">
          <p className="text-sm font-semibold uppercase tracking-wider text-brand-600">Everything in one place</p>
          <h2 className="mt-3 font-display text-3xl font-semibold text-ink sm:text-4xl">Replace the spreadsheets, receipt books and WhatsApp chaos.</h2>
          <p className="mt-4 text-lg text-muted">Every module shares the same records, so a payment, a mark or an absence shows up everywhere it matters — instantly.</p>
        </div>
        <div className="mt-14 grid gap-px overflow-hidden rounded-2xl border border-line bg-line sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map(({ icon: Icon, title, text }) => (
            <div key={title} className="group bg-white p-6 transition-colors hover:bg-brand-50/40">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-50 text-brand-600 transition-colors group-hover:bg-brand-700 group-hover:text-gold-400">
                <Icon className="h-5 w-5" />
              </span>
              <h3 className="mt-4 text-base font-semibold text-ink">{title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-muted">{text}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

const PORTALS = [
  { id: 'leaders', label: 'Leadership', title: 'See the whole school at a glance', points: ['Live attendance and registers outstanding', 'Collections, balances and defaulters', 'Admissions pipeline and enrolment by grade', 'Full audit trail of every change'] },
  { id: 'teachers', label: 'Teachers', title: 'Less admin, more teaching', points: ['Today’s lessons and classes on one screen', 'Take a register in under a minute', 'Enter marks once — grades and positions are automatic', 'Write report card comments in place'] },
  { id: 'bursar', label: 'Bursar', title: 'Fees that reconcile themselves', points: ['Bill a whole term in one click', 'M-Pesa payments receipted automatically', 'Duplicate references are blocked', 'Statements parents can see any time'] },
  { id: 'parents', label: 'Parents', title: 'Everything about their child, on their phone', points: ['Invited by SMS the moment their child is enrolled', 'Sign in with a phone number — no email needed', 'Fee balance and pay by M-Pesa', 'Report cards, results, attendance and homework'] },
];

function Portals() {
  const [active, setActive] = useState(PORTALS[0].id);
  const portal = PORTALS.find((p) => p.id === active)!;
  return (
    <section id="portals" className="scroll-mt-20 bg-white py-20 sm:py-28">
      <div className="mx-auto grid max-w-7xl gap-12 px-4 sm:px-6 lg:grid-cols-2 lg:px-8">
        <div>
          <p className="text-sm font-semibold uppercase tracking-wider text-brand-600">Built for your whole community</p>
          <h2 className="mt-3 font-display text-3xl font-semibold text-ink sm:text-4xl">The right view for every person in your school.</h2>
          <p className="mt-4 text-lg text-muted">Each person signs in to a workspace shaped around their job — and only sees what their role allows.</p>
          <div className="mt-8 flex flex-wrap gap-2" role="tablist">
            {PORTALS.map((p) => (
              <button
                key={p.id}
                type="button"
                role="tab"
                aria-selected={active === p.id}
                onClick={() => setActive(p.id)}
                className={cx('rounded-full px-4 py-2 text-sm font-semibold transition-colors', active === p.id ? 'bg-brand-800 text-white' : 'bg-paper text-muted hover:text-ink')}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>
        <div className="rounded-3xl bg-paper p-8 sm:p-10" role="tabpanel">
          <h3 className="font-display text-2xl font-semibold text-ink">{portal.title}</h3>
          <ul className="mt-6 space-y-4">
            {portal.points.map((point) => (
              <li key={point} className="flex items-start gap-3">
                <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-brand-700 text-white">
                  <Check className="h-3 w-3" />
                </span>
                <span className="text-ink">{point}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}

function Spotlight() {
  return (
    <section className="py-20 sm:py-28">
      <div className="mx-auto grid max-w-7xl gap-6 px-4 sm:px-6 lg:grid-cols-2 lg:px-8">
        <div className="relative overflow-hidden rounded-3xl bg-brand-800 p-8 text-white sm:p-10">
          <Smartphone className="h-8 w-8 text-gold-400" />
          <h3 className="mt-5 font-display text-2xl font-semibold sm:text-3xl">Parents pay by M-Pesa. Receipts write themselves.</h3>
          <p className="mt-4 text-white/75">
            Parents tap “Pay fees”, confirm the STK prompt on their phone, and the payment is receipted against the right learner — no more
            matching paybill statements by hand.
          </p>
          <div className="mt-8 rounded-2xl bg-white/[0.07] p-4 ring-1 ring-white/10">
            <div className="flex items-center justify-between text-sm">
              <span className="text-white/70">Receipt RCT-2026-00418</span>
              <span className="rounded-full bg-brand-500/30 px-2 py-0.5 text-xs font-semibold text-brand-100">Completed</span>
            </div>
            <p className="mt-2 text-2xl font-semibold tabular-nums">KES 15,000</p>
            <p className="text-xs text-white/60">M-Pesa · balance updated instantly</p>
          </div>
        </div>
        <div className="relative overflow-hidden rounded-3xl border border-line bg-white p-8 sm:p-10">
          <FileSpreadsheet className="h-8 w-8 text-brand-600" />
          <h3 className="mt-5 font-display text-2xl font-semibold text-ink sm:text-3xl">CBC report cards in minutes, not weekends.</h3>
          <p className="mt-4 text-muted">
            Teachers enter marks once. Weighted averages, EE/ME/AE/BE ratings, class positions and comments come together into a printable
            report card for every learner.
          </p>
          <div className="mt-8 overflow-hidden rounded-2xl border border-line">
            {[
              ['Mathematics', '84', 'EE'],
              ['English', '76', 'ME'],
              ['Integrated Science', '91', 'EE'],
              ['Kiswahili', '68', 'ME'],
            ].map(([s, m, r]) => (
              <div key={s} className="flex items-center justify-between border-b border-line px-4 py-2.5 text-sm last:border-0">
                <span className="text-ink">{s}</span>
                <span className="flex items-center gap-3">
                  <span className="tabular-nums text-muted">{m}%</span>
                  <span className={cx('rounded-full px-2 py-0.5 text-xs font-semibold', r === 'EE' ? 'bg-brand-50 text-brand-700' : 'bg-gold-50 text-gold-600')}>{r}</span>
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

function HowItWorks() {
  const steps = [
    { n: '01', title: 'Create your school', text: 'Sign up in two minutes. We set up your terms, subjects and bell schedule for you.' },
    { n: '02', title: 'Invite your team', text: 'Send teachers, the bursar and staff a personal link by WhatsApp, SMS or email. Each sees only what their role needs.' },
    { n: '03', title: 'Enrol learners — parents join automatically', text: 'Import from Excel or enrol one by one. Each parent gets an SMS link to the portal, and you start collecting fees by M-Pesa.' },
  ];
  return (
    <section className="bg-white py-20 sm:py-28">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-2xl text-center">
          <p className="text-sm font-semibold uppercase tracking-wider text-brand-600">Go live this week</p>
          <h2 className="mt-3 font-display text-3xl font-semibold text-ink sm:text-4xl">From sign-up to first fee payment in three steps.</h2>
          <p className="mt-4 text-lg text-muted">A guided checklist walks you through setup, so nothing gets missed.</p>
        </div>
        <ol className="mt-14 grid gap-6 md:grid-cols-3">
          {steps.map((s) => (
            <li key={s.n} className="relative rounded-2xl border border-line bg-paper p-7">
              <span className="font-display text-4xl font-semibold text-gold-500">{s.n}</span>
              <h3 className="mt-4 text-lg font-semibold text-ink">{s.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-muted">{s.text}</p>
            </li>
          ))}
        </ol>
        <div className="mt-10 text-center">
          <LinkButton to="/signup" size="lg">
            Create your school <ArrowRight className="h-4 w-4" />
          </LinkButton>
        </div>
      </div>
    </section>
  );
}

function Security() {
  const items = [
    { icon: Lock, title: 'Isolated school databases', text: 'Every school gets its own database schema. One school can never see another school’s records.' },
    { icon: ShieldCheck, title: 'Role-based access', text: 'Teachers, bursars, parents and learners only see what their role allows — enforced on the server.' },
    { icon: ClipboardCheck, title: 'Complete audit trail', text: 'Sign-ins, payments, reversals, mark changes and edits are logged with who did it and when.' },
  ];
  return (
    <section id="security" className="scroll-mt-20 py-20 sm:py-28">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="rounded-3xl bg-brand-900 px-6 py-14 text-white sm:px-12">
          <div className="max-w-2xl">
            <p className="text-sm font-semibold uppercase tracking-wider text-gold-400">Security & privacy</p>
            <h2 className="mt-3 font-display text-3xl font-semibold sm:text-4xl">Learner data deserves serious protection.</h2>
          </div>
          <div className="mt-10 grid gap-8 md:grid-cols-3">
            {items.map(({ icon: Icon, title, text }) => (
              <div key={title}>
                <Icon className="h-6 w-6 text-gold-400" />
                <h3 className="mt-4 text-base font-semibold">{title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-white/70">{text}</p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

function Pricing() {
  return (
    <section id="pricing" className="scroll-mt-20 bg-white py-20 sm:py-28">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-2xl text-center">
          <p className="text-sm font-semibold uppercase tracking-wider text-brand-600">Simple pricing</p>
          <h2 className="mt-3 font-display text-3xl font-semibold text-ink sm:text-4xl">Pay per learner, per term. Start free.</h2>
          <p className="mt-4 text-lg text-muted">Every plan includes unlimited staff, parent and learner accounts. Try everything free for {BRAND.trialDays} days.</p>
        </div>
        <div className="mt-14 grid gap-6 lg:grid-cols-3">
          {PLANS.map((plan) => (
            <div
              key={plan.id}
              className={cx('relative flex flex-col rounded-3xl border p-8', plan.highlighted ? 'border-brand-700 bg-brand-800 text-white shadow-pop' : 'border-line bg-paper')}
            >
              {plan.highlighted && <span className="absolute -top-3 left-8 rounded-full bg-gold-400 px-3 py-1 text-xs font-bold text-brand-900">Most popular</span>}
              <h3 className={cx('text-lg font-semibold', plan.highlighted ? 'text-white' : 'text-ink')}>{plan.name}</h3>
              <p className={cx('mt-2 text-sm', plan.highlighted ? 'text-white/70' : 'text-muted')}>{plan.blurb}</p>
              <p className="mt-6">
                <span className="font-display text-4xl font-semibold">{plan.price}</span>
                <span className={cx('ml-2 text-sm', plan.highlighted ? 'text-white/70' : 'text-muted')}>{plan.unit}</span>
              </p>
              <ul className="mt-8 flex-1 space-y-3">
                {plan.features.map((f) => (
                  <li key={f} className="flex items-start gap-2.5 text-sm">
                    <Check className={cx('mt-0.5 h-4 w-4 shrink-0', plan.highlighted ? 'text-gold-400' : 'text-brand-600')} />
                    <span>{f}</span>
                  </li>
                ))}
              </ul>
              {plan.id === 'enterprise' ? (
                <a href="#demo" className={cx('mt-8 inline-flex h-11 items-center justify-center rounded-lg border text-sm font-semibold', 'border-line bg-white text-ink hover:border-brand-300')}>
                  {plan.cta}
                </a>
              ) : (
                <LinkButton to={`/signup?plan=${plan.id}`} variant={plan.highlighted ? 'gold' : 'primary'} className="mt-8 h-11">
                  {plan.cta}
                </LinkButton>
              )}
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

const FAQS = [
  ['How long does setup take?', 'Most schools are live within a day. When you sign up we create your terms, subjects and bell schedule; you add classes, import learners from Excel and invite staff. A checklist on your dashboard guides each step.'],
  ['Does it support the CBC curriculum?', 'Yes. Assessments can use numeric marks or CBC ratings (EE, ME, AE, BE), your grading scale is configurable, and report cards show both. 8-4-4, IGCSE and other systems work too.'],
  ['How do M-Pesa payments work?', 'Parents start a payment from their portal and approve the STK prompt on their phone. When Safaricom confirms it, a receipt is created automatically against the right learner and their balance updates.'],
  ['Can we import our existing records?', 'Yes. Upload a CSV exported from Excel with learner names, classes and guardian phone numbers. Rows that need attention are listed so you can fix and re-upload them.'],
  ['Is our data private?', 'Each school’s records live in a separate database schema, access is controlled by role on the server, and every important action is written to an audit log your administrators can review.'],
  ['What happens after the free trial?', 'Choose a plan and keep going with all your data intact. If you decide not to continue, contact us and we will export your records for you.'],
];

function Faq() {
  const [open, setOpen] = useState<number | null>(0);
  return (
    <section id="faq" className="scroll-mt-20 py-20 sm:py-28">
      <div className="mx-auto max-w-3xl px-4 sm:px-6 lg:px-8">
        <h2 className="text-center font-display text-3xl font-semibold text-ink sm:text-4xl">Questions schools ask us</h2>
        <div className="mt-10 divide-y divide-line rounded-2xl border border-line bg-white">
          {FAQS.map(([q, a], i) => (
            <div key={q}>
              <button type="button" className="flex w-full items-center justify-between gap-4 px-6 py-5 text-left" onClick={() => setOpen(open === i ? null : i)} aria-expanded={open === i}>
                <span className="font-semibold text-ink">{q}</span>
                <ChevronDown className={cx('h-5 w-5 shrink-0 text-muted transition-transform', open === i && 'rotate-180')} />
              </button>
              {open === i && <p className="px-6 pb-5 text-sm leading-relaxed text-muted">{a}</p>}
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function DemoRequest() {
  const [form, setForm] = useState({ name: '', email: '', phone: '', school_name: '', role: '', student_estimate: '', message: '' });
  const [status, setStatus] = useState<'idle' | 'sending' | 'sent'>('idle');
  const [error, setError] = useState('');
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setStatus('sending');
    try {
      await api.post('/public/leads', { ...form, student_estimate: form.student_estimate || undefined });
      setStatus('sent');
    } catch (err: any) {
      setError(err.message);
      setStatus('idle');
    }
  };

  return (
    <section id="demo" className="scroll-mt-20 bg-white py-20 sm:py-28">
      <div className="mx-auto grid max-w-7xl gap-12 px-4 sm:px-6 lg:grid-cols-2 lg:px-8">
        <div>
          <p className="text-sm font-semibold uppercase tracking-wider text-brand-600">Book a walkthrough</p>
          <h2 className="mt-3 font-display text-3xl font-semibold text-ink sm:text-4xl">See it with your own school’s workflow.</h2>
          <p className="mt-4 text-lg text-muted">
            Tell us a little about your school and we will arrange a 30-minute walkthrough — including how to move your existing records across.
          </p>
          <ul className="mt-8 space-y-3 text-sm text-ink">
            {['A tour shaped around your role', 'Help planning your data migration', 'Pricing for multi-campus groups'].map((t) => (
              <li key={t} className="flex items-center gap-2.5">
                <Check className="h-4 w-4 text-brand-600" /> {t}
              </li>
            ))}
          </ul>
        </div>
        <div className="rounded-3xl border border-line bg-paper p-6 sm:p-8">
          {status === 'sent' ? (
            <div className="py-10 text-center">
              <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-brand-700 text-white">
                <Check className="h-6 w-6" />
              </span>
              <h3 className="mt-4 text-lg font-semibold text-ink">Thank you — we’ll be in touch.</h3>
              <p className="mt-2 text-sm text-muted">Expect a call or email within one working day. In the meantime, feel free to explore the live demo.</p>
              <LinkButton to="/login?demo=1" variant="secondary" className="mt-6">
                Explore the demo
              </LinkButton>
            </div>
          ) : (
            <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
              <Field label="Your name" required>
                <Input value={form.name} onChange={set('name')} required autoComplete="name" />
              </Field>
              <Field label="Work email" required>
                <Input type="email" value={form.email} onChange={set('email')} required autoComplete="email" />
              </Field>
              <Field label="Phone">
                <Input type="tel" value={form.phone} onChange={set('phone')} autoComplete="tel" placeholder="+254 7…" />
              </Field>
              <Field label="Your role">
                <Input value={form.role} onChange={set('role')} placeholder="Principal, director, bursar…" />
              </Field>
              <Field label="School name">
                <Input value={form.school_name} onChange={set('school_name')} autoComplete="organization" />
              </Field>
              <Field label="Number of learners">
                <Input type="number" min={1} value={form.student_estimate} onChange={set('student_estimate')} />
              </Field>
              <Field label="Anything we should know?" className="sm:col-span-2">
                <Textarea value={form.message} onChange={set('message')} placeholder="Current system, number of campuses, timelines…" />
              </Field>
              {error && (
                <Notice tone="error" className="sm:col-span-2">
                  {error}
                </Notice>
              )}
              <Button type="submit" size="lg" loading={status === 'sending'} className="sm:col-span-2">
                Request a walkthrough
              </Button>
            </form>
          )}
        </div>
      </div>
    </section>
  );
}

function FinalCta() {
  return (
    <section className="hero-glow relative overflow-hidden">
      <div className="grid-lines absolute inset-0 opacity-60" aria-hidden />
      <div className="relative mx-auto max-w-4xl px-4 py-20 text-center text-white sm:px-6 sm:py-24 lg:px-8">
        <h2 className="font-display text-3xl font-semibold sm:text-5xl">Give your school its time back.</h2>
        <p className="mx-auto mt-5 max-w-xl text-lg text-white/75">Start your free {BRAND.trialDays}-day trial today. No card, no contract — just a better way to run your school.</p>
        <div className="mt-9 flex flex-col justify-center gap-3 sm:flex-row">
          <LinkButton to="/signup" variant="gold" size="lg">
            Start free trial <ArrowRight className="h-4 w-4" />
          </LinkButton>
          <Link to="/login?demo=1" className="inline-flex h-12 items-center justify-center rounded-lg border border-white/20 px-6 font-semibold text-white hover:bg-white/10">
            Try the live demo
          </Link>
        </div>
      </div>
    </section>
  );
}
