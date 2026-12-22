import { FormEvent, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRightLeft,
  BadgeCheck,
  Building2,
  CalendarDays,
  Clock,
  ExternalLink,
  GraduationCap,
  MapPin,
  Pencil,
  Send,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { ROLE_LABELS, Role, useAuth } from '../../lib/auth';
import { api } from '../../lib/api';
import { useApi } from '../../lib/useApi';
import { formatDate, formatMoney, formatMoneyCompact, formatNumber, timeAgo } from '../../lib/format';
import { Avatar, Badge, Button, Card, CardHeader, Checkbox, ErrorState, Field, Input, KeyValue, Loading, Modal, Notice, PageHeader, Progress, Select, Stat, Textarea, cx, useToast } from '../../ui';
import { InviteTeamModal } from './People';

const OWNERSHIP_LABELS: Record<string, string> = {
  public: 'Public',
  private: 'Private',
  faith_based: 'Faith-based',
  community: 'Community',
  international: 'International',
};
const SCHOOL_TYPES: Record<string, string> = {
  pre_primary: 'Pre-primary / ECDE',
  primary: 'Primary school',
  junior_secondary: 'Junior school',
  secondary: 'Secondary / senior school',
  mixed: 'Mixed (several levels)',
  college: 'College / TVET',
};

function VerificationBanner({ school }: { school: any }) {
  if (school.verification_status === 'verified') {
    return (
      <div className="flex items-center gap-2 rounded-xl border border-brand-200 bg-brand-50 px-4 py-3 text-sm text-brand-800">
        <BadgeCheck className="h-5 w-5 shrink-0 text-brand-600" />
        <span>
          <strong>Verified school.</strong> {school.verified_at ? `Confirmed ${formatDate(school.verified_at)}.` : ''} Online admissions and bulk messaging are available.
        </span>
      </div>
    );
  }
  if (school.verification_status === 'rejected') {
    return (
      <Notice tone="error">
        <strong>Verification needs attention.</strong> {school.verification_notes || 'Please review the official details below.'} Update the details and we’ll check again.
      </Notice>
    );
  }
  return (
    <Notice tone="warning">
      <strong>Verification in progress.</strong> We’re confirming the school’s registration details — usually within one working day. Everything works during your trial; online
      admissions and bulk SMS/email unlock once the school is verified.
    </Notice>
  );
}

export default function SchoolProfile() {
  const { user } = useAuth();
  const { data, loading, error, reload } = useApi<any>('/school/profile');
  const [editing, setEditing] = useState(false);
  const [handover, setHandover] = useState(false);
  const [inviting, setInviting] = useState(false);
  if (loading && !data) return <Loading />;
  if (error) return <ErrorState message={error} onRetry={reload} />;
  if (!data) return null;
  const s = data.school;
  const c = data.counts;
  const readOnly = user?.role === 'board';
  const portalRate = Number(c.guardians) ? Math.round((Number(c.parents_on_portal) / Number(c.guardians)) * 100) : 0;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={readOnly ? 'Board of Management view' : undefined}
        title="School profile"
        description="The school’s official record. It belongs to the school — it stays the same when administrators change."
        actions={
          data.can_edit && (
            <>
              {data.can_handover && <Button variant="secondary" icon={<ArrowRightLeft className="h-4 w-4" />} onClick={() => setHandover(true)}>Hand over administration</Button>}
              <Button icon={<Pencil className="h-4 w-4" />} onClick={() => setEditing(true)}>Edit official details</Button>
            </>
          )
        }
      />

      <VerificationBanner school={s} />

      <Card padded={false} className="overflow-hidden">
        <div className="flex flex-col gap-5 bg-brand-800 p-6 text-white sm:flex-row sm:items-center">
          {s.logo_url ? (
            <img src={s.logo_url} alt="" className="h-16 w-16 rounded-2xl bg-white object-contain p-1" />
          ) : (
            <span className="flex h-16 w-16 items-center justify-center rounded-2xl bg-white/10"><GraduationCap className="h-8 w-8 text-gold-400" /></span>
          )}
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-display text-2xl font-semibold">{s.name}</h2>
              {s.verification_status === 'verified' && <BadgeCheck className="h-5 w-5 text-gold-400" aria-label="Verified" />}
            </div>
            {s.motto && <p className="text-sm italic text-white/70">{s.motto}</p>}
            <p className="mt-1 text-sm text-white/70">
              {[SCHOOL_TYPES[s.school_type], s.curriculum, OWNERSHIP_LABELS[s.ownership]].filter(Boolean).join(' · ')}
            </p>
          </div>
          <div className="text-sm text-white/70 sm:text-right">
            <p>On the platform since {formatDate(s.created_at)}</p>
            <p>{s.plan === 'trial' && s.trial_ends_at ? `Free trial until ${formatDate(s.trial_ends_at)}` : `${String(s.plan).charAt(0).toUpperCase()}${String(s.plan).slice(1)} plan`}</p>
          </div>
        </div>
        <div className="grid gap-6 p-6 lg:grid-cols-2">
          <section>
            <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-ink"><ShieldCheck className="h-4 w-4 text-brand-600" /> Official identity</h3>
            <KeyValue
              items={[
                ['Ministry of Education registration no.', s.registration_number || (s.registration_pending ? 'Registration in progress' : 'Not provided')],
                ['KNEC centre code', s.knec_code],
                ['Ownership', OWNERSHIP_LABELS[s.ownership]],
                ['Head teacher / principal', s.head_teacher_name],
                ['Curriculum', s.curriculum],
                ['Type of school', SCHOOL_TYPES[s.school_type]],
              ]}
            />
          </section>
          <section>
            <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-ink"><MapPin className="h-4 w-4 text-brand-600" /> Location & contacts</h3>
            <KeyValue
              items={[
                ['County', s.county],
                ['Sub-county', s.sub_county],
                ['Physical address', s.physical_address],
                ['School phone', s.official_phone ? <a href={`tel:${s.official_phone}`} className="text-brand-700">{s.official_phone}</a> : null],
                ['School email', s.official_email ? <a href={`mailto:${s.official_email}`} className="text-brand-700">{s.official_email}</a> : null],
                ['Website', s.website ? <a href={s.website} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-brand-700">{s.website.replace(/^https?:\/\//, '')} <ExternalLink className="h-3 w-3" /></a> : null],
              ]}
            />
          </section>
        </div>
      </Card>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Learners" value={formatNumber(c.students)} icon={<GraduationCap className="h-4 w-4" />} hint={`${formatNumber(c.girls)} girls · ${formatNumber(c.boys)} boys · ${formatNumber(c.boarders)} boarders`} />
        <Stat label="Staff" value={formatNumber(Number(c.teachers) + Number(c.support_staff))} icon={<Users className="h-4 w-4" />} tone="sky" hint={`${formatNumber(c.teachers)} teaching · ${formatNumber(c.support_staff)} support`} />
        <Stat label="Classes" value={formatNumber(c.classes)} icon={<Building2 className="h-4 w-4" />} tone="gold" hint={`Across ${formatNumber(c.grades)} grades`} />
        <Stat label="Attendance (30 days)" value={c.attendance_30d === null ? '—' : `${c.attendance_30d}%`} icon={<Clock className="h-4 w-4" />} tone="rose" hint={`${portalRate}% of parents use the portal`} />
      </div>

      <div className="grid gap-6 xl:grid-cols-[1.3fr_1fr]">
        <Card>
          <CardHeader
            title="Leadership & administration"
            description="Who manages the school on the platform. Administrators can change; the school’s record stays."
            action={data.can_edit && <Button size="sm" variant="secondary" icon={<Send className="h-3.5 w-3.5" />} onClick={() => setInviting(true)}>Invite</Button>}
          />
          <ul className="divide-y divide-line">
            {data.leadership.map((p: any) => (
              <li key={p.id} className="flex items-center gap-3 py-3">
                <Avatar name={`${p.first_name} ${p.last_name}`} size={36} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-ink">
                    {p.first_name} {p.last_name}
                    {p.id === user?.id && <span className="ml-1 text-xs font-normal text-muted">(you)</span>}
                  </p>
                  <p className="truncate text-xs text-muted">{[p.job_title, p.email, p.phone].filter(Boolean).join(' · ')}</p>
                  {(p.position_labels?.length > 0 || p.departments_led?.length > 0) && (
                    <div className="mt-1 flex flex-wrap gap-1">
                      {p.position_labels?.map((l: string) => <span key={l} className="rounded-full bg-violet-50 px-2 py-0.5 text-[10px] font-medium text-violet-700">{l}</span>)}
                      {p.departments_led?.map((d: string) => <span key={d} className="rounded-full bg-sky-50 px-2 py-0.5 text-[10px] font-medium text-sky-700">Head of {d}</span>)}
                    </div>
                  )}
                </div>
                <div className="text-right">
                  <Badge tone={p.role === 'admin' || p.role === 'super_admin' ? 'green' : p.role === 'board' ? 'purple' : 'neutral'}>{ROLE_LABELS[p.role as Role] || p.role_name}</Badge>
                  <p className="mt-1 text-[11px] text-muted">{p.status === 'pending' ? 'Invitation pending' : p.status === 'suspended' ? 'Suspended' : p.last_login_at ? `Active ${timeAgo(p.last_login_at)}` : 'Not signed in yet'}</p>
                </div>
              </li>
            ))}
          </ul>
          {!data.leadership.some((p: any) => p.role === 'board') && data.can_edit && (
            <Notice tone="info" className="mt-4">
              Give your Board of Management view-only access to the whole school — dashboards, learners, staff, academics and finance. Choose <strong>Board member</strong> when inviting.
            </Notice>
          )}
        </Card>

        <div className="space-y-6">
          {data.finance && (
            <Card>
              <CardHeader title="Finance snapshot" action={<Link to="/app/finance" className="text-xs font-semibold text-brand-700">Open finance →</Link>} />
              <div className="grid grid-cols-2 gap-4">
                <div><p className="text-xs text-muted">Billed (all time)</p><p className="font-semibold tabular-nums">{formatMoneyCompact(data.finance.billed, data.currency)}</p></div>
                <div><p className="text-xs text-muted">Collected</p><p className="font-semibold tabular-nums">{formatMoneyCompact(data.finance.collected, data.currency)}</p></div>
                <div><p className="text-xs text-muted">Collected this year</p><p className="font-semibold tabular-nums">{formatMoneyCompact(data.finance.collected_ytd, data.currency)}</p></div>
                <div><p className="text-xs text-muted">Expenses this year</p><p className="font-semibold tabular-nums">{formatMoneyCompact(data.finance.expenses_ytd, data.currency)}</p></div>
              </div>
              <div className="mt-4">
                <div className="mb-1 flex justify-between text-xs text-muted">
                  <span>Outstanding {formatMoney(data.finance.outstanding, data.currency)}</span>
                  <span className="font-semibold text-ink">{data.finance.collection_rate ?? 0}% collected</span>
                </div>
                <Progress value={data.finance.collection_rate || 0} tone="gold" />
              </div>
            </Card>
          )}
          <Card>
            <CardHeader title="Academic calendar" action={data.term && <Badge tone="green">{data.term.name}</Badge>} />
            <ul className="space-y-2 text-sm">
              {data.terms.map((t: any) => (
                <li key={t.id} className={cx('flex items-center justify-between rounded-lg px-3 py-2', t.is_active ? 'bg-brand-50' : 'bg-paper')}>
                  <span className="flex items-center gap-2 font-medium"><CalendarDays className="h-4 w-4 text-brand-600" /> {t.name}</span>
                  <span className="text-xs text-muted">{formatDate(t.start_date)} – {formatDate(t.end_date)}</span>
                </li>
              ))}
            </ul>
          </Card>
          {s.admissions_link && (
            <Card>
              <CardHeader title="Public admissions page" />
              <p className="text-sm text-muted">{s.verification_status === 'verified' ? 'Parents can apply online here.' : 'Opens once the school is verified.'}</p>
              <a href={s.admissions_link} target="_blank" rel="noreferrer" className="mt-2 inline-flex items-center gap-1 text-sm font-semibold text-brand-700">
                {window.location.origin}{s.admissions_link} <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </Card>
          )}
        </div>
      </div>

      {editing && <EditDetailsModal school={s} onClose={() => setEditing(false)} onDone={reload} />}
      {handover && <HandoverModal leadership={data.leadership} onClose={() => setHandover(false)} />}
      {inviting && <InviteTeamModal onClose={() => setInviting(false)} onDone={reload} />}
    </div>
  );
}

function EditDetailsModal({ school, onClose, onDone }: { school: any; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const { refresh } = useAuth();
  const keys = ['name', 'registration_number', 'knec_code', 'ownership', 'school_type', 'curriculum', 'county', 'sub_county', 'physical_address', 'official_email', 'official_phone', 'website', 'head_teacher_name'];
  const [form, setForm] = useState<Record<string, string>>(() => Object.fromEntries(keys.map((k) => [k, school[k] ?? ''])));
  const [pending, setPending] = useState(Boolean(school.registration_pending));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const set = (k: string) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const regChanged = (form.registration_number || '') !== (school.registration_number || '');

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const res = await api.put('/school/details', { ...form, registration_pending: pending && !form.registration_number });
      toast(res.reverification ? 'Saved — the new registration number will be re-verified' : 'School details updated');
      await refresh();
      onDone();
      onClose();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };
  return (
    <Modal open onClose={onClose} size="lg" title="Official school details" description="Used for verification and printed on report cards, receipts and statements." footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" form="school-form" loading={saving}>Save details</Button></>}>
      <form id="school-form" onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
        <Field label="School name" required className="sm:col-span-2"><Input value={form.name} onChange={set('name')} required /></Field>
        <Field label="Ministry of Education registration no." hint={regChanged && school.verification_status === 'verified' ? 'Changing this re-opens verification.' : undefined}>
          <Input value={form.registration_number} onChange={set('registration_number')} disabled={pending && !form.registration_number} />
        </Field>
        <Field label="KNEC centre code"><Input value={form.knec_code} onChange={set('knec_code')} /></Field>
        <div className="sm:col-span-2"><Checkbox label="Registration is still in progress" checked={pending && !form.registration_number} onChange={setPending} /></div>
        <Field label="Ownership"><Select value={form.ownership} onChange={set('ownership')}><option value="">Choose</option>{Object.entries(OWNERSHIP_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select></Field>
        <Field label="Type of school"><Select value={form.school_type} onChange={set('school_type')}><option value="">Choose</option>{Object.entries(SCHOOL_TYPES).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select></Field>
        <Field label="Curriculum"><Select value={form.curriculum} onChange={set('curriculum')}>{['CBC', '8-4-4', 'IGCSE', 'IB', 'American', 'Other'].map((c) => <option key={c}>{c}</option>)}</Select></Field>
        <Field label="Head teacher / principal"><Input value={form.head_teacher_name} onChange={set('head_teacher_name')} /></Field>
        <Field label="County"><Input value={form.county} onChange={set('county')} /></Field>
        <Field label="Sub-county"><Input value={form.sub_county} onChange={set('sub_county')} /></Field>
        <Field label="Physical address" className="sm:col-span-2"><Textarea value={form.physical_address} onChange={set('physical_address')} /></Field>
        <Field label="School phone"><Input type="tel" value={form.official_phone} onChange={set('official_phone')} /></Field>
        <Field label="School email"><Input type="email" value={form.official_email} onChange={set('official_email')} /></Field>
        <Field label="Website" className="sm:col-span-2"><Input value={form.website} onChange={set('website')} placeholder="https://" /></Field>
        {error && <Notice tone="error" className="sm:col-span-2">{error}</Notice>}
      </form>
    </Modal>
  );
}

function HandoverModal({ leadership, onClose }: { leadership: any[]; onClose: () => void }) {
  const { user, signOut, refresh } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const people = useApi<any>('/users');
  const candidates = (people.data?.users || []).filter((u: any) => u.id !== user?.id && !['parent', 'student'].includes(u.role));
  const [target, setTarget] = useState('');
  const [myRole, setMyRole] = useState('principal');
  const [confirmText, setConfirmText] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const chosen = candidates.find((u: any) => u.id === target);

  const submit = async () => {
    setSaving(true);
    setError('');
    try {
      const res = await api.post('/school/handover', { user_id: target, my_new_role: myRole });
      toast(`${res.new_admin} is now the school administrator`);
      if (myRole === 'leave') signOut();
      else {
        await refresh();
        navigate('/app');
      }
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title="Hand over administration"
      description="For when the head teacher or school administrator changes. The school’s records, settings and history stay exactly as they are."
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button variant="danger" onClick={submit} loading={saving} disabled={!chosen || chosen.status !== 'active' || confirmText.trim().toUpperCase() !== 'HAND OVER'}>Hand over</Button></>}
    >
      <div className="space-y-4">
        <Field label="New administrator" hint="They must already have an active account. Invite them first if needed.">
          <Select value={target} onChange={(e) => setTarget(e.target.value)}>
            <option value="">Choose a person</option>
            {candidates.map((u: any) => (
              <option key={u.id} value={u.id} disabled={u.status !== 'active'}>
                {u.first_name} {u.last_name} — {ROLE_LABELS[u.role as Role] || u.role}{u.status === 'pending' ? ' (invitation pending)' : ''}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="After the handover, I will">
          <Select value={myRole} onChange={(e) => setMyRole(e.target.value)}>
            <option value="admin">Stay on as an administrator too</option>
            <option value="principal">Continue as principal</option>
            <option value="deputy_principal">Continue as deputy principal</option>
            <option value="teacher">Continue as a teacher</option>
            <option value="board">Join the board (view-only)</option>
            <option value="staff">Continue as staff</option>
            <option value="leave">Leave — remove my access</option>
          </Select>
        </Field>
        {myRole === 'leave' && <Notice tone="warning"><AlertTriangle className="mr-1 inline h-4 w-4" />Your account will be suspended and you’ll be signed out straight away.</Notice>}
        <Field label="Type HAND OVER to confirm"><Input value={confirmText} onChange={(e) => setConfirmText(e.target.value)} /></Field>
        {leadership.length > 0 && <p className="text-xs text-muted">The change is recorded in the audit log with your name and the time.</p>}
        {error && <Notice tone="error">{error}</Notice>}
      </div>
    </Modal>
  );
}

