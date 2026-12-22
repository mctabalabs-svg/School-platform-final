import { Link, useSearchParams } from 'react-router-dom';
import {
  ArrowRight,
  BadgeCheck,
  CalendarDays,
  CheckCircle2,
  Circle,
  ClipboardCheck,
  Clock,
  Copy,
  GraduationCap,
  Megaphone,
  NotebookPen,

  Users,
  Wallet,
} from 'lucide-react';
import { can, useAuth } from '../../lib/auth';
import { api } from '../../lib/api';
import { useApi } from '../../lib/useApi';
import { formatDate, formatMoney, formatMoneyCompact, formatNumber, methodLabel, timeAgo, titleCase } from '../../lib/format';
import { Avatar, BarChart, Badge, Button, Card, CardHeader, EmptyState, ErrorState, HBarList, LinkButton, Loading, Notice, Progress, Stat, cx, statusTone, useToast } from '../../ui';

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

export default function Dashboard() {
  const { user } = useAuth();
  const { data, error, loading, reload } = useApi<any>('/dashboard');
  const [params] = useSearchParams();
  if (loading && !data) return <Loading />;
  if (error) return <ErrorState message={error} onRetry={reload} />;
  if (!data) return null;

  const firstName = user?.name.split(' ')[0];
  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-sm text-muted">{formatDate(new Date(), { weekday: 'long', day: 'numeric', month: 'long' })}{data.term ? ` · ${data.term.name}` : ''}</p>
          <h1 className="font-display text-2xl font-semibold text-ink sm:text-3xl">
            {greeting()}, {firstName}
          </h1>
        </div>
      </div>
      {params.get('welcome') === 'invite' ? (
        <Notice tone="success">
          <strong>Welcome to {user?.school_name}!</strong>{' '}
          {user?.role === 'parent'
            ? 'Your children’s fees, results, attendance and homework are all here. You can sign in any time with your phone number or email.'
            : 'Your account is ready. Everything you see is tailored to your role.'}
        </Notice>
      ) : params.get('welcome') ? (
        <Notice tone="success">
          <strong>Your school is ready.</strong> We set up your terms, subjects and bell schedule. Next, invite your team and enrol learners — parents are invited automatically.
        </Notice>
      ) : null}
      {data.role === 'parent' || data.role === 'student' ? (
        <PortalDashboard data={data} />
      ) : data.role === 'teacher' ? (
        <TeacherDashboard data={data} />
      ) : (
        <LeadershipDashboard data={data} />
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */

function Onboarding() {
  const { data, reload } = useApi<any>('/onboarding');
  const toast = useToast();
  if (!data || data.dismissed) return null;
  const total = data.steps.length;
  const nextStep = data.steps.find((s: any) => !s.done);
  const admissionsUrl = data.admissions_link ? `${window.location.origin}${data.admissions_link}` : null;
  return (
    <Card className="overflow-hidden" padded={false}>
      <div className="grid lg:grid-cols-[320px_1fr]">
        <div className="bg-brand-800 p-6 text-white">
          <p className="text-xs font-semibold uppercase tracking-wider text-gold-400">Getting started</p>
          <h2 className="mt-2 font-display text-xl font-semibold">Set up your school</h2>
          <p className="mt-2 text-sm text-white/70">
            {data.completed} of {total} steps complete
          </p>
          <div className="mt-3 h-2 rounded-full bg-white/15">
            <div className="h-full rounded-full bg-gold-400" style={{ width: `${(data.completed / total) * 100}%` }} />
          </div>
          {nextStep && (
            <LinkButton to={nextStep.link} variant="gold" className="mt-5">
              Next: {nextStep.title.split(' ').slice(0, 3).join(' ')} <ArrowRight className="h-4 w-4" />
            </LinkButton>
          )}
          {admissionsUrl && (
            <div className="mt-6 rounded-xl bg-white/[0.07] p-3 ring-1 ring-white/10">
              <p className="text-xs font-semibold">Your online admissions page</p>
              <div className="mt-1.5 flex items-center gap-2">
                <code className="truncate text-xs text-white/70">{admissionsUrl}</code>
                <button type="button" aria-label="Copy admissions link" onClick={() => { void navigator.clipboard?.writeText(admissionsUrl); toast('Link copied'); }} className="rounded p-1 text-white/70 hover:bg-white/10">
                  <Copy className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}
        </div>
        <div className="p-3 sm:p-4">
          <ul className="grid gap-1 sm:grid-cols-2">
            {data.steps.map((step: any) => (
              <li key={step.id}>
                <Link to={step.link} className="flex items-start gap-3 rounded-xl p-3 transition hover:bg-paper">
                  {step.done ? <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-brand-500" /> : <Circle className="mt-0.5 h-5 w-5 shrink-0 text-slate-300" />}
                  <span>
                    <span className={cx('block text-sm font-semibold', step.done ? 'text-muted line-through decoration-slate-300' : 'text-ink')}>{step.title}</span>
                    <span className="block text-xs text-muted">{step.description}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          <div className="flex justify-end px-3 pb-1">
            <Button
              size="sm"
              variant="ghost"
              onClick={async () => {
                await api.post('/onboarding/dismiss');
                void reload();
              }}
            >
              {data.completed === total ? 'Done — hide checklist' : 'Hide checklist'}
            </Button>
          </div>
        </div>
      </div>
    </Card>
  );
}

const CAP_LINKS: Record<string, Array<{ label: string; to: string }>> = {
  academics: [
    { label: 'Timetable', to: '/app/timetable' },
    { label: 'All assessments', to: '/app/gradebook' },
    { label: 'Class broadsheets', to: '/app/reports?class=' },
  ],
  discipline: [{ label: 'Discipline register', to: '/app/welfare' }],
  welfare: [{ label: 'Clinic & health', to: '/app/welfare' }],
  boarding: [{ label: 'Dormitories & boarders', to: '/app/transport' }],
  admissions: [{ label: 'Admissions', to: '/app/admissions' }],
  events: [{ label: 'School calendar', to: '/app/calendar' }],
  communications: [{ label: 'Announcements', to: '/app/announcements' }],
};

/** Shortcuts to the work that comes with the person's responsibilities. */
function MyResponsibilities() {
  const { user } = useAuth();
  const positions = user?.positions || [];
  const departments = user?.departments_led || [];
  if (!positions.length && !departments.length) return null;
  const links = [...new Map((user?.capabilities || []).flatMap((c) => CAP_LINKS[c] || []).map((l) => [l.to, l])).values()];
  if (departments.length) links.unshift({ label: `${departments.length > 1 ? 'Department' : departments[0]} overview`, to: '/app/departments?tab=departments' });
  return (
    <Card>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-brand-600">Your responsibilities</p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {positions.map((p) => <Badge key={p.id} tone="purple">{p.label}</Badge>)}
            {departments.map((d) => <Badge key={d} tone="blue">Head of {d}</Badge>)}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {links.map((l) => (
            <LinkButton key={l.label} to={l.to} variant="secondary" size="sm">{l.label}</LinkButton>
          ))}
        </div>
      </div>
    </Card>
  );
}

function LeadershipDashboard({ data }: { data: any }) {
  const { user } = useAuth();
  const c = data.counts;
  const a = data.attendance_today;
  const f = data.finance;
  const currency = data.currency;
  return (
    <>
      {can(user, 'leadership') && <Onboarding />}
      <MyResponsibilities />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat
          label="Active learners"
          value={formatNumber(c.students)}
          icon={<GraduationCap className="h-4 w-4" />}
          hint={`${formatNumber(c.girls)} girls · ${formatNumber(c.boys)} boys${Number(c.new_students) ? ` · ${c.new_students} new this month` : ''}`}
        />
        <Stat
          label="Attendance today"
          value={a.rate === null ? '—' : `${a.rate}%`}
          icon={<ClipboardCheck className="h-4 w-4" />}
          tone="sky"
          hint={a.marked ? `${a.registers_done} of ${c.classes} registers · ${a.absent} absent` : 'No registers taken yet today'}
        />
        {f ? (
          <Stat
            label="Fees collected"
            value={f.collection_rate === null ? '—' : `${f.collection_rate}%`}
            icon={<Wallet className="h-4 w-4" />}
            tone="gold"
            hint={`${formatMoneyCompact(f.collected, currency)} of ${formatMoneyCompact(f.billed, currency)} billed`}
          />
        ) : (
          <Stat label="Classes" value={formatNumber(c.classes)} icon={<Users className="h-4 w-4" />} tone="gold" />
        )}
        <Stat
          label="Staff"
          value={formatNumber(c.staff)}
          icon={<Users className="h-4 w-4" />}
          tone="rose"
          hint={`${formatNumber(c.teachers)} teaching · ${Number(c.pending_admissions)} applications pending`}
        />
      </div>

      <div className="grid gap-6 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader title="Attendance rate" description="School-wide, last three weeks" action={<LinkButton to="/app/attendance" variant="ghost" size="sm">Registers <ArrowRight className="h-3.5 w-3.5" /></LinkButton>} />
          <BarChart
            label="Daily attendance rate"
            data={data.attendance_trend.map((d: any) => ({ label: formatDate(d.date, { day: 'numeric', month: 'short' }), value: Number(d.rate), sublabel: formatDate(d.date, { weekday: 'short', day: 'numeric', month: 'short' }) }))}
            format={(v) => `${v}%`}
            max={100}
          />
        </Card>
        <Card>
          <CardHeader title="Learners by grade" />
          <HBarList items={data.enrolment_by_grade.map((g: any) => ({ label: g.grade, value: Number(g.students) }))} format={formatNumber} />
        </Card>
      </div>

      <div className="grid gap-6 xl:grid-cols-3">
        {f && (
          <Card>
            <CardHeader title="Collections" action={<LinkButton to="/app/finance" variant="ghost" size="sm">Finance <ArrowRight className="h-3.5 w-3.5" /></LinkButton>} />
            <div className="grid grid-cols-2 gap-4">
              <div>
                <p className="text-xs text-muted">Today</p>
                <p className="text-lg font-semibold tabular-nums">{formatMoney(f.collected_today, currency)}</p>
              </div>
              <div>
                <p className="text-xs text-muted">This month</p>
                <p className="text-lg font-semibold tabular-nums">{formatMoney(f.collected_month, currency)}</p>
              </div>
            </div>
            <div className="mt-4">
              <div className="mb-1 flex justify-between text-xs text-muted">
                <span>Outstanding</span>
                <span className="font-semibold text-ink">{formatMoney(f.outstanding, currency)}</span>
              </div>
              <Progress value={f.collection_rate || 0} tone="gold" />
            </div>
            <ul className="mt-5 divide-y divide-line">
              {data.recent_payments.map((p: any) => (
                <li key={p.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                  <span className="min-w-0">
                    <span className="block truncate font-medium text-ink">{p.student_name}</span>
                    <span className="text-xs text-muted">{methodLabel(p.method)} · {formatDate(p.paid_at)}</span>
                  </span>
                  <span className="shrink-0 font-semibold tabular-nums text-brand-700">{formatMoney(p.amount, currency)}</span>
                </li>
              ))}
            </ul>
          </Card>
        )}
        <AnnouncementsCard items={data.announcements} />
        <EventsCard items={data.events} />
      </div>

      {data.activity.length > 0 && (
        <Card>
          <CardHeader title="Recent activity" action={can(user, 'owners') ? <LinkButton to="/app/settings?tab=audit" variant="ghost" size="sm">Audit log <ArrowRight className="h-3.5 w-3.5" /></LinkButton> : undefined} />
          <ul className="divide-y divide-line">
            {data.activity.map((item: any) => (
              <li key={item.id} className="flex items-center justify-between gap-4 py-2.5 text-sm">
                <span className="min-w-0 truncate">
                  <span className="font-medium text-ink">{titleCase(item.action.toLowerCase())}</span>
                  <span className="text-muted"> · {item.actor.replace(/\s*<.*>/, '')}</span>
                </span>
                <span className="shrink-0 text-xs text-muted">{timeAgo(item.created_at)}</span>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </>
  );
}

function TeacherDashboard({ data }: { data: any }) {
  const pending = data.classes.filter((c: any) => !c.register_done);
  return (
    <>
      <MyResponsibilities />
      {pending.length > 0 && (
        <Notice tone="warning">
          {pending.length === 1 ? `Today’s register for ${pending[0].title} hasn’t been taken yet.` : `${pending.length} of your class registers haven’t been taken today.`}{' '}
          <Link to="/app/attendance" className="font-semibold underline">
            Take attendance
          </Link>
        </Notice>
      )}
      <div className="grid gap-6 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader title="Today’s lessons" description={formatDate(new Date(), { weekday: 'long' })} action={<LinkButton to="/app/timetable" variant="ghost" size="sm">Full timetable <ArrowRight className="h-3.5 w-3.5" /></LinkButton>} />
          {data.lessons_today.length === 0 ? (
            <EmptyState icon={<Clock className="h-5 w-5" />} title="No lessons scheduled today" description="Your timetable is empty for today." />
          ) : (
            <ol className="space-y-2">
              {data.lessons_today.map((l: any) => (
                <li key={l.id} className="flex items-center gap-4 rounded-xl border border-line p-3">
                  <span className="w-20 shrink-0 text-xs font-semibold tabular-nums text-muted">
                    {l.start_time}–{l.end_time}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-ink">{l.subject}</span>
                    <span className="text-xs text-muted">{l.class_name}{l.room ? ` · ${l.room}` : ''}</span>
                  </span>
                  <Badge>{l.period}</Badge>
                </li>
              ))}
            </ol>
          )}
        </Card>
        <Card>
          <CardHeader title="My classes" />
          <ul className="space-y-2">
            {data.classes.map((c: any) => (
              <li key={c.id} className="flex items-center justify-between gap-3 rounded-xl border border-line p-3">
                <span className="min-w-0">
                  <Link to={`/app/classes/${c.id}`} className="block truncate text-sm font-semibold text-ink hover:text-brand-700">
                    {c.title}
                  </Link>
                  <span className="text-xs text-muted">{c.students} learners{c.is_class_teacher ? ' · class teacher' : ''}</span>
                </span>
                {c.register_done ? <Badge tone="green"><BadgeCheck className="h-3 w-3" /> Register done</Badge> : <Badge tone="gold">Register due</Badge>}
              </li>
            ))}
            {!data.classes.length && <p className="text-sm text-muted">You are not assigned to any classes yet.</p>}
          </ul>
        </Card>
      </div>
      <div className="grid gap-6 xl:grid-cols-3">
        <Card className="xl:col-span-1">
          <CardHeader title="Marking" action={<LinkButton to="/app/gradebook" variant="ghost" size="sm">Gradebook <ArrowRight className="h-3.5 w-3.5" /></LinkButton>} />
          <ul className="space-y-3">
            {data.marking.map((m: any) => {
              const pct = Number(m.students) ? (Number(m.marked) / Number(m.students)) * 100 : 0;
              return (
                <li key={m.id}>
                  <Link to={`/app/gradebook?assessment=${m.id}`} className="block">
                    <div className="flex justify-between gap-2 text-sm">
                      <span className="truncate font-medium text-ink">{m.title}</span>
                      <span className="shrink-0 text-xs text-muted">{m.marked}/{m.students}</span>
                    </div>
                    <p className="mb-1.5 text-xs text-muted">{m.class_name}</p>
                    <Progress value={pct} tone={pct === 100 ? 'brand' : 'gold'} />
                  </Link>
                </li>
              );
            })}
            {!data.marking.length && <p className="text-sm text-muted">No assessments yet.</p>}
          </ul>
        </Card>
        <AnnouncementsCard items={data.announcements} />
        <EventsCard items={data.events} />
      </div>
    </>
  );
}

function PortalDashboard({ data }: { data: any }) {
  const isParent = data.role === 'parent';
  const currency = data.currency;
  return (
    <>
      {data.children.length === 0 && (
        <Card>
          <EmptyState icon={<GraduationCap className="h-5 w-5" />} title="No learners linked yet" description="Ask the school office to link your account to your child’s record." />
        </Card>
      )}
      <div className="grid gap-4 lg:grid-cols-2">
        {data.children.map((child: any) => (
          <Card key={child.id}>
            <div className="flex items-center gap-3">
              <Avatar name={`${child.first_name} ${child.last_name}`} src={child.avatar_url} size={48} />
              <div className="min-w-0 flex-1">
                <Link to={`/app/students/${child.id}`} className="block truncate font-semibold text-ink hover:text-brand-700">
                  {child.first_name} {child.last_name}
                </Link>
                <p className="text-xs text-muted">{child.class_name || 'No class'} · {child.student_id}</p>
              </div>
            </div>
            <div className="mt-5 grid grid-cols-3 gap-3 text-center">
              <div className="rounded-xl bg-paper p-3">
                <p className="text-[11px] text-muted">Attendance</p>
                <p className="mt-1 font-semibold tabular-nums">{child.attendance_rate === null ? '—' : `${child.attendance_rate}%`}</p>
              </div>
              <div className="rounded-xl bg-paper p-3">
                <p className="text-[11px] text-muted">Term average</p>
                <p className="mt-1 font-semibold tabular-nums">{child.term_average === null ? '—' : `${child.term_average}%`}</p>
              </div>
              <div className={cx('rounded-xl p-3', Number(child.balance) > 0 ? 'bg-gold-50' : 'bg-brand-50')}>
                <p className="text-[11px] text-muted">Fee balance</p>
                <p className="mt-1 font-semibold tabular-nums">{formatMoneyCompact(Math.max(0, Number(child.balance)), currency)}</p>
              </div>
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              {isParent && Number(child.balance) > 0 && (
                <LinkButton to={`/app/fees?student=${child.id}`} variant="gold" size="sm" icon={<Wallet className="h-3.5 w-3.5" />}>
                  Pay fees
                </LinkButton>
              )}
              <LinkButton to={`/app/reports?student=${child.id}`} variant="secondary" size="sm">
                Report card
              </LinkButton>
              <LinkButton to={`/app/homework?student=${child.id}`} variant="secondary" size="sm" icon={<NotebookPen className="h-3.5 w-3.5" />}>
                Homework{Number(child.assignments_due) ? ` (${child.assignments_due} due)` : ''}
              </LinkButton>
            </div>
          </Card>
        ))}
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <AnnouncementsCard items={data.announcements} />
        <EventsCard items={data.events} />
      </div>
      {isParent && (data.payment.paybill || data.payment.bank_details) && (
        <Card>
          <CardHeader title="Other ways to pay" />
          <div className="grid gap-4 sm:grid-cols-2 text-sm">
            {data.payment.paybill && (
              <div>
                <p className="text-xs text-muted">M-Pesa paybill</p>
                <p className="font-medium text-ink">{data.payment.paybill}</p>
              </div>
            )}
            {data.payment.bank_details && (
              <div>
                <p className="text-xs text-muted">Bank</p>
                <p className="whitespace-pre-line font-medium text-ink">{data.payment.bank_details}</p>
              </div>
            )}
          </div>
        </Card>
      )}
    </>
  );
}

function AnnouncementsCard({ items }: { items: any[] }) {
  return (
    <Card>
      <CardHeader title="Announcements" action={<LinkButton to="/app/announcements" variant="ghost" size="sm">All <ArrowRight className="h-3.5 w-3.5" /></LinkButton>} />
      {items.length === 0 ? (
        <EmptyState icon={<Megaphone className="h-5 w-5" />} title="No announcements" />
      ) : (
        <ul className="space-y-3">
          {items.map((a) => (
            <li key={a.id} className="rounded-xl border border-line p-3">
              <div className="flex items-center gap-2">
                <p className="truncate text-sm font-semibold text-ink">{a.title}</p>
                {a.priority !== 'normal' && <Badge tone={a.priority === 'urgent' ? 'red' : 'gold'}>{a.priority}</Badge>}
              </div>
              <p className="mt-1 line-clamp-2 text-xs text-muted">{a.body}</p>
              <p className="mt-1.5 text-[11px] text-slate-400">{timeAgo(a.published_at)}</p>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function EventsCard({ items }: { items: any[] }) {
  return (
    <Card>
      <CardHeader title="Coming up" action={<LinkButton to="/app/calendar" variant="ghost" size="sm">Calendar <ArrowRight className="h-3.5 w-3.5" /></LinkButton>} />
      {items.length === 0 ? (
        <EmptyState icon={<CalendarDays className="h-5 w-5" />} title="Nothing scheduled" />
      ) : (
        <ul className="space-y-2">
          {items.map((e) => {
            const d = new Date(`${String(e.start_date).slice(0, 10)}T00:00:00`);
            return (
              <li key={e.id} className="flex items-center gap-3">
                <span className="flex h-11 w-11 shrink-0 flex-col items-center justify-center rounded-xl bg-brand-50 text-brand-700">
                  <span className="text-[10px] font-semibold uppercase">{d.toLocaleDateString('en-KE', { month: 'short' })}</span>
                  <span className="text-sm font-bold leading-none">{d.getDate()}</span>
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium text-ink">{e.title}</span>
                  <span className="text-xs text-muted">
                    <Badge tone={statusTone(e.category)} className="mr-1.5">{titleCase(e.category)}</Badge>
                    {e.location}
                  </span>
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
