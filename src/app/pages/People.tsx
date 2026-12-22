import { FormEvent, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, Copy, Download, ExternalLink, Pencil, Plus, Send, UserPlus, Users, UsersRound, X } from 'lucide-react';
import { InviteShare, wasDelivered } from '../InviteShare';
import { ROLE_LABELS, can, useAuth } from '../../lib/auth';
import { api, qs } from '../../lib/api';
import { useApi, useDebounced } from '../../lib/useApi';
import { downloadCsv, formatDate, formatMoney, timeAgo, titleCase } from '../../lib/format';
import {
  Avatar,
  Badge,
  Button,
  Card,
  CardHeader,
  EmptyState,
  ErrorState,
  Field,
  Input,
  KeyValue,
  Loading,
  Modal,
  Notice,
  PageHeader,
  SearchInput,
  Select,
  Table,
  Tabs,
  Td,
  Textarea,
  Th,
  Tr,
  statusTone,
  useToast,
} from '../../ui';
import { InviteGuardianModal } from './StudentProfile';

/* ================================================================== */
/* Admissions                                                           */
/* ================================================================== */

const STAGES = ['submitted', 'reviewing', 'interview', 'accepted', 'enrolled', 'rejected'] as const;

export function Admissions() {
  const { school } = useAuth();
  const toast = useToast();
  const [stage, setStage] = useState<string>('submitted');
  const { data, loading, error, reload } = useApi<any>('/admissions');
  const [selected, setSelected] = useState<any>(null);
  const [adding, setAdding] = useState(false);
  const link = school?.slug ? `${window.location.origin}/apply/${school.slug}` : null;
  const list = (data?.applications || []).filter((a: any) => a.status === stage);

  return (
    <div>
      <PageHeader
        title="Admissions"
        description="Review applications, schedule interviews and enrol new learners."
        actions={
          <>
            {link && (
              <Button
                variant="secondary"
                icon={<Copy className="h-4 w-4" />}
                onClick={() => {
                  void navigator.clipboard?.writeText(link);
                  toast('Application link copied — share it on your website or WhatsApp');
                }}
              >
                Copy application link
              </Button>
            )}
            <Button icon={<Plus className="h-4 w-4" />} onClick={() => setAdding(true)}>
              New application
            </Button>
          </>
        }
      />
      {link && (
        <Notice tone="info" className="mb-5">
          Parents can apply online at{' '}
          <a href={link} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-semibold underline">
            {link.replace(/^https?:\/\//, '')} <ExternalLink className="h-3 w-3" />
          </a>
          . New applications appear here automatically.
        </Notice>
      )}
      <Tabs tabs={STAGES.map((s) => ({ id: s, label: titleCase(s), count: data?.counts?.[s] || 0 }))} value={stage} onChange={setStage} />
      <Card padded={false}>
        {loading && !data ? (
          <Loading />
        ) : error ? (
          <div className="p-5"><ErrorState message={error} onRetry={reload} /></div>
        ) : !list.length ? (
          <EmptyState icon={<UserPlus className="h-5 w-5" />} title={`No ${stage} applications`} />
        ) : (
          <Table>
            <thead><tr><Th>Applicant</Th><Th>Reference</Th><Th>Applying for</Th><Th>Parent / guardian</Th><Th>Source</Th><Th>Received</Th></tr></thead>
            <tbody>
              {list.map((a: any) => (
                <Tr key={a.id} onClick={() => setSelected(a)}>
                  <Td className="font-medium text-ink">{a.first_name} {a.last_name}</Td>
                  <Td className="tabular-nums text-muted">{a.application_no}</Td>
                  <Td>{a.applying_for}</Td>
                  <Td><span className="block">{a.guardian_name}</span><span className="text-xs text-muted">{a.guardian_phone}</span></Td>
                  <Td><Badge tone={a.source === 'online' ? 'blue' : 'neutral'}>{a.source}</Badge></Td>
                  <Td className="text-muted">{timeAgo(a.created_at)}</Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
      {selected && <ApplicationModal application={selected} onClose={() => setSelected(null)} onChange={() => { setSelected(null); void reload(); }} />}
      {adding && <NewApplicationModal onClose={() => setAdding(false)} onDone={reload} />}
    </div>
  );
}

function ApplicationModal({ application: a, onClose, onChange }: { application: any; onClose: () => void; onChange: () => void }) {
  const toast = useToast();
  const navigate = useNavigate();
  const classes = useApi<any>('/classes');
  const [classId, setClassId] = useState('');
  const [interview, setInterview] = useState(a.interview_date ? String(a.interview_date).slice(0, 10) : '');
  const [notes, setNotes] = useState(a.decision_notes || '');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  const update = async (status: string) => {
    setBusy(status);
    setError('');
    try {
      await api.patch(`/admissions/${a.id}`, { status, interview_date: interview || null, decision_notes: notes || null });
      toast(`Application moved to ${status}`);
      onChange();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  };
  const enrol = async () => {
    setBusy('enrol');
    setError('');
    try {
      const data = await api.post(`/admissions/${a.id}/enroll`, { class_id: classId });
      const invited = (data.guardians || []).filter((g: any) => g.kind === "invited").length;
      toast(invited ? `${a.first_name} is enrolled — the parent has been invited to the portal` : `${a.first_name} is now enrolled`);
      navigate(`/app/students/${data.student.id}`);
    } catch (err: any) {
      setError(err.message);
      setBusy('');
    }
  };
  const suggested = (classes.data?.classes || []).filter((c: any) => c.grade === a.applying_for);

  return (
    <Modal open onClose={onClose} size="lg" title={`${a.first_name} ${a.last_name}`} description={`${a.application_no} · applying for ${a.applying_for}`}>
      <div className="space-y-6">
        <div className="flex items-center gap-2"><Badge tone={statusTone(a.status)}>{titleCase(a.status)}</Badge><span className="text-xs text-muted">Received {formatDate(a.created_at)} via {a.source}</span></div>
        <KeyValue
          items={[
            ['Date of birth', formatDate(a.date_of_birth)],
            ['Gender', titleCase(a.gender)],
            ['Previous school', a.previous_school],
            ['Parent / guardian', `${a.guardian_name}${a.guardian_relationship ? ` (${a.guardian_relationship})` : ''}`],
            ['Phone', <a href={`tel:${a.guardian_phone}`} className="text-brand-700">{a.guardian_phone}</a>],
            ['Email', a.guardian_email],
          ]}
        />
        {a.notes && <Notice tone="info">{a.notes}</Notice>}
        {a.status !== 'enrolled' && (
          <>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Interview / assessment date"><Input type="date" value={interview} onChange={(e) => setInterview(e.target.value)} /></Field>
              <Field label="Decision notes" className="sm:col-span-2"><Textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Interview outcome, documents outstanding…" /></Field>
            </div>
            <div className="flex flex-wrap gap-2">
              {a.status !== 'reviewing' && <Button variant="secondary" loading={busy === 'reviewing'} onClick={() => update('reviewing')}>Mark as reviewing</Button>}
              {a.status !== 'interview' && <Button variant="secondary" loading={busy === 'interview'} onClick={() => update('interview')}>Invite to interview</Button>}
              {a.status !== 'accepted' && <Button variant="secondary" loading={busy === 'accepted'} onClick={() => update('accepted')}>Accept</Button>}
              {a.status !== 'rejected' && <Button variant="ghost" className="text-rose-700" loading={busy === 'rejected'} onClick={() => update('rejected')}>Decline</Button>}
            </div>
            {a.status !== 'rejected' && (
              <div className="rounded-xl border border-brand-200 bg-brand-50/60 p-4">
                <p className="text-sm font-semibold text-ink">Enrol this applicant</p>
                <p className="mt-0.5 text-xs text-muted">Creates the student record and links the guardian in one step.</p>
                <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                  <Select value={classId} onChange={(e) => setClassId(e.target.value)} className="flex-1">
                    <option value="">Choose a class</option>
                    {suggested.length > 0 && <optgroup label={`Suggested — ${a.applying_for}`}>{suggested.map((c: any) => <option key={c.id} value={c.id}>{c.title} ({c.student_count}/{c.capacity})</option>)}</optgroup>}
                    <optgroup label="All classes">{classes.data?.classes.map((c: any) => <option key={c.id} value={c.id}>{c.title}</option>)}</optgroup>
                  </Select>
                  <Button onClick={enrol} loading={busy === 'enrol'} disabled={!classId}>Enrol student</Button>
                </div>
              </div>
            )}
          </>
        )}
        {a.status === 'enrolled' && a.student_id && <Link to={`/app/students/${a.student_id}`} className="text-sm font-semibold text-brand-700">Open student record →</Link>}
        {error && <Notice tone="error">{error}</Notice>}
      </div>
    </Modal>
  );
}

function NewApplicationModal({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [form, setForm] = useState({ first_name: '', last_name: '', date_of_birth: '', gender: '', applying_for: '', previous_school: '', guardian_name: '', guardian_phone: '', guardian_email: '', guardian_relationship: 'Mother', notes: '' });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const set = (k: string) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      await api.post('/admissions', form);
      toast('Application recorded');
      onDone();
      onClose();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };
  return (
    <Modal open onClose={onClose} size="lg" title="Record a walk-in application" footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" form="app-form" loading={saving}>Save application</Button></>}>
      <form id="app-form" onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
        <Field label="First name" required><Input value={form.first_name} onChange={set('first_name')} required /></Field>
        <Field label="Last name" required><Input value={form.last_name} onChange={set('last_name')} required /></Field>
        <Field label="Date of birth"><Input type="date" value={form.date_of_birth} onChange={set('date_of_birth')} /></Field>
        <Field label="Gender"><Select value={form.gender} onChange={set('gender')}><option value="">—</option><option value="female">Female</option><option value="male">Male</option></Select></Field>
        <Field label="Applying for" required><Input value={form.applying_for} onChange={set('applying_for')} required placeholder="e.g. Grade 7" /></Field>
        <Field label="Previous school"><Input value={form.previous_school} onChange={set('previous_school')} /></Field>
        <Field label="Parent / guardian name" required><Input value={form.guardian_name} onChange={set('guardian_name')} required /></Field>
        <Field label="Phone" required><Input type="tel" value={form.guardian_phone} onChange={set('guardian_phone')} required /></Field>
        <Field label="Email"><Input type="email" value={form.guardian_email} onChange={set('guardian_email')} /></Field>
        <Field label="Relationship"><Select value={form.guardian_relationship} onChange={set('guardian_relationship')}>{['Mother', 'Father', 'Guardian', 'Other'].map((r) => <option key={r}>{r}</option>)}</Select></Field>
        <Field label="Notes" className="sm:col-span-2"><Textarea value={form.notes} onChange={set('notes')} /></Field>
        {error && <Notice tone="error" className="sm:col-span-2">{error}</Notice>}
      </form>
    </Modal>
  );
}

/* ================================================================== */
/* Guardians                                                            */
/* ================================================================== */

export function Guardians() {
  const { user } = useAuth();
  const [params] = useSearchParams();
  const [search, setSearch] = useState('');
  const debounced = useDebounced(search);
  const { data, loading, error, reload } = useApi<any>(`/guardians${qs({ search: debounced })}`);
  const [inviting, setInviting] = useState<any>(null);
  const [bulk, setBulk] = useState(false);
  const focus = params.get('focus');
  const canManage = can(user, 'leadership');
  const list = data?.guardians || [];
  const active = list.filter((g: any) => g.login_status === 'active').length;
  const pending = list.filter((g: any) => g.login_status === 'pending').length;
  const notInvited = list.filter((g: any) => !g.has_login).length;

  return (
    <div>
      <PageHeader
        title="Parents & guardians"
        description={data ? `${list.length} guardians · ${active} using the parent portal · ${pending} invited · ${notInvited} not yet invited` : undefined}
        actions={canManage && notInvited + pending > 0 && <Button icon={<Send className="h-4 w-4" />} onClick={() => setBulk(true)}>Invite all parents</Button>}
      />
      <SearchInput value={search} onChange={setSearch} placeholder="Search by name, phone or email" className="mb-4 max-w-md" />
      <Card padded={false}>
        {loading && !data ? <Loading /> : error ? <div className="p-5"><ErrorState message={error} onRetry={reload} /></div> : !data.guardians.length ? (
          <EmptyState icon={<UsersRound className="h-5 w-5" />} title="No guardians yet" description="Guardians are added when you enrol students or through each student’s profile." />
        ) : (
          <Table>
            <thead><tr><Th>Guardian</Th><Th>Contact</Th><Th>Children</Th><Th>Portal</Th>{canManage && <Th />}</tr></thead>
            <tbody>
              {data.guardians.map((g: any) => (
                <Tr key={g.id} className={focus === g.id ? 'bg-gold-50' : undefined}>
                  <Td>
                    <div className="flex items-center gap-3">
                      <Avatar name={`${g.first_name} ${g.last_name}`} size={32} />
                      <span className="font-medium text-ink">{g.first_name} {g.last_name}</span>
                    </div>
                  </Td>
                  <Td><a href={`tel:${g.phone}`} className="block hover:text-brand-700">{g.phone}</a><span className="text-xs text-muted">{g.email}</span></Td>
                  <Td>
                    <div className="flex flex-wrap gap-1">
                      {g.children.map((c: any) => (
                        <Link key={c.id} to={`/app/students/${c.id}`} className="rounded-full bg-paper px-2 py-0.5 text-xs font-medium text-ink hover:bg-brand-50">
                          {c.name}{c.class_name ? ` · ${c.class_name}` : ''}
                        </Link>
                      ))}
                    </div>
                  </Td>
                  <Td>{g.login_status === 'active' ? <Badge tone="green">Using portal</Badge> : g.login_status === 'pending' ? <Badge tone="gold">Invited</Badge> : <Badge>Not invited</Badge>}</Td>
                  {canManage && (
                    <Td align="right">
                      {g.login_status !== 'active' && (
                        <Button size="sm" variant="secondary" icon={<Send className="h-3.5 w-3.5" />} onClick={() => setInviting(g)}>
                          {g.login_status === 'pending' ? 'Resend' : 'Invite'}
                        </Button>
                      )}
                    </Td>
                  )}
                </Tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
      {inviting && <InviteGuardianModal guardian={inviting} onClose={() => setInviting(null)} onDone={reload} />}
      {bulk && <BulkParentInviteModal count={notInvited + pending} onClose={() => setBulk(false)} onDone={reload} />}
    </div>
  );
}

function BulkParentInviteModal({ count, onClose, onDone }: { count: number; onClose: () => void; onDone: () => void }) {
  const [result, setResult] = useState<any>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const send = async () => {
    setSending(true);
    setError('');
    try {
      setResult(await api.post('/guardians/invite-all'));
      onDone();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSending(false);
    }
  };
  const delivered = result ? result.links.filter((l: any) => wasDelivered(l.delivery)).length : 0;
  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title="Invite parents to the portal"
      footer={
        result ? (
          <>
            {result.links.length > 0 && (
              <Button variant="secondary" icon={<Download className="h-4 w-4" />} onClick={() => downloadCsv('parent-invitations.csv', result.links.map((l: any) => ({ name: l.name, phone: l.phone, email: l.email, link: l.link, delivered: wasDelivered(l.delivery) ? 'yes' : 'no' })))}>
                Download links (CSV)
              </Button>
            )}
            <Button onClick={onClose}>Done</Button>
          </>
        ) : (
          <>
            <Button variant="secondary" onClick={onClose}>Cancel</Button>
            <Button onClick={send} loading={sending} icon={<Send className="h-4 w-4" />}>Send {count} invitations</Button>
          </>
        )
      }
    >
      {result ? (
        <div className="space-y-4">
          <Notice tone={delivered === result.invited ? 'success' : 'info'}>
            {result.invited} invitations created. {delivered} delivered by SMS or email
            {delivered < result.invited ? ' — share the rest by WhatsApp below, or download the list.' : '.'}
          </Notice>
          {result.skipped.length > 0 && (
            <details className="rounded-xl border border-line p-3 text-sm">
              <summary className="cursor-pointer font-semibold">{result.skipped.length} guardians skipped</summary>
              <ul className="mt-2 space-y-1 text-muted">
                {result.skipped.map((s: any, i: number) => (
                  <li key={i}>{s.name}: {s.reason}</li>
                ))}
              </ul>
            </details>
          )}
          <div className="max-h-[50vh] space-y-2 overflow-y-auto">
            {result.links.filter((l: any) => !wasDelivered(l.delivery)).map((l: any, i: number) => (
              <InviteShare key={i} invitation={l} compact />
            ))}
          </div>
        </div>
      ) : (
        <div className="space-y-4 text-sm text-muted">
          <p>
            Every parent or guardian of an active learner who isn’t using the portal yet will receive a personal link by SMS (and email where we have one). Parents who were already
            invited get a fresh link.
          </p>
          <ul className="space-y-2">
            {['See fee balances and pay by M-Pesa', 'View report cards, results and attendance', 'Follow homework, the timetable and school announcements'].map((t) => (
              <li key={t} className="flex items-center gap-2 text-ink">
                <CheckCircle2 className="h-4 w-4 text-brand-600" /> {t}
              </li>
            ))}
          </ul>
          {error && <Notice tone="error">{error}</Notice>}
        </div>
      )}
    </Modal>
  );
}

/* ================================================================== */
/* Invite team                                                          */
/* ================================================================== */

type InviteRow = { first_name: string; last_name: string; contact: string; role: string; job_title: string };
const emptyRow = (): InviteRow => ({ first_name: '', last_name: '', contact: '', role: 'teacher', job_title: '' });

const ROLE_HINTS: Record<string, string> = {
  teacher: 'Their classes, registers, gradebook and timetable',
  accountant: 'Fees, invoices, receipts and expenses',
  principal: 'The whole school, including finance',
  deputy_principal: 'Academics, people and discipline',
  admin: 'Everything, including settings and users',
  librarian: 'The library catalogue and loans',
  nurse: 'Clinic visits and learners’ health notes',
  staff: 'Announcements, calendar and timetable',
  board: 'View-only: dashboards, school profile, learners, staff, academics and finance',
};

/** Invite one or more colleagues at once; each gets a personal link for their role. */
export function InviteTeamModal({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const { user } = useAuth();
  const [rows, setRows] = useState<InviteRow[]>([emptyRow()]);
  const [results, setResults] = useState<Array<{ row: InviteRow; invitation?: any; error?: string }> | null>(null);
  const [sending, setSending] = useState(false);
  const roles = LOGIN_ROLES.filter((r) => r !== 'admin' || ['admin', 'super_admin', 'principal'].includes(user!.role));
  const update = (i: number, key: keyof InviteRow, value: string) => setRows((list) => list.map((r, j) => (j === i ? { ...r, [key]: value } : r)));
  const ready = rows.filter((r) => r.first_name.trim() && r.last_name.trim() && r.contact.trim());

  const send = async () => {
    setSending(true);
    const out: Array<{ row: InviteRow; invitation?: any; error?: string }> = [];
    for (const row of ready) {
      const isEmail = row.contact.includes('@');
      try {
        const data = await api.post('/team/invite', {
          first_name: row.first_name,
          last_name: row.last_name,
          role: row.role,
          job_title: row.job_title || undefined,
          ...(isEmail ? { email: row.contact } : { phone: row.contact }),
        });
        out.push({ row, invitation: data.invitation });
      } catch (err: any) {
        out.push({ row, error: err.message });
      }
    }
    setResults(out);
    setSending(false);
    onDone();
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="xl"
      title={results ? 'Invitations sent' : 'Invite your team'}
      description={results ? undefined : 'Each person gets a personal link to choose their password. They’ll only see what their role allows.'}
      footer={
        results ? (
          <>
            <Button variant="secondary" onClick={() => { setResults(null); setRows([emptyRow()]); }}>Invite more</Button>
            <Button onClick={onClose}>Done</Button>
          </>
        ) : (
          <>
            <Button variant="secondary" onClick={onClose}>Cancel</Button>
            <Button onClick={send} loading={sending} disabled={!ready.length} icon={<Send className="h-4 w-4" />}>
              Send {ready.length || ''} invitation{ready.length === 1 ? '' : 's'}
            </Button>
          </>
        )
      }
    >
      {results ? (
        <div className="space-y-3">
          {results.map((r, i) =>
            r.invitation ? (
              <InviteShare key={i} invitation={r.invitation} />
            ) : (
              <Notice key={i} tone="error">
                <strong>{r.row.first_name} {r.row.last_name}:</strong> {r.error}
              </Notice>
            )
          )}
        </div>
      ) : (
        <div className="space-y-3">
          <div className="hidden grid-cols-[1fr_1fr_1.3fr_1fr_auto] gap-2 px-1 text-[11px] font-semibold uppercase text-muted md:grid">
            <span>First name</span>
            <span>Last name</span>
            <span>Email or phone</span>
            <span>Role</span>
            <span />
          </div>
          {rows.map((row, i) => (
            <div key={i} className="rounded-xl border border-line p-3 md:border-0 md:p-0">
              <div className="grid gap-2 md:grid-cols-[1fr_1fr_1.3fr_1fr_auto] md:items-center">
                <Input value={row.first_name} onChange={(e) => update(i, 'first_name', e.target.value)} placeholder="First name" aria-label="First name" autoFocus={i === rows.length - 1} />
                <Input value={row.last_name} onChange={(e) => update(i, 'last_name', e.target.value)} placeholder="Last name" aria-label="Last name" />
                <Input value={row.contact} onChange={(e) => update(i, 'contact', e.target.value)} placeholder="name@school.ac.ke or 0712…" aria-label="Email or phone" />
                <Select value={row.role} onChange={(e) => update(i, 'role', e.target.value)} aria-label="Role">
                  {roles.map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
                </Select>
                <Button size="sm" variant="ghost" aria-label="Remove row" icon={<X className="h-4 w-4" />} onClick={() => setRows((list) => (list.length > 1 ? list.filter((_, j) => j !== i) : [emptyRow()]))} />
              </div>
              <p className="mt-1 px-1 text-[11px] text-muted">{ROLE_LABELS[row.role as keyof typeof ROLE_LABELS]} access: {ROLE_HINTS[row.role]}</p>
            </div>
          ))}
          <Button size="sm" variant="secondary" icon={<Plus className="h-3.5 w-3.5" />} onClick={() => setRows((list) => [...list, emptyRow()])}>
            Add another person
          </Button>
          <Notice tone="info">Links expire after 7 days. You can resend them any time from Settings → Users &amp; access.</Notice>
        </div>
      )}
    </Modal>
  );
}

/* ================================================================== */
/* Staff                                                                */
/* ================================================================== */

export function Staff() {
  const { user, settings } = useAuth();
  const navigate = useNavigate();
  const [search, setSearch] = useState('');
  const [type, setType] = useState('');
  const [status, setStatus] = useState('active');
  const debounced = useDebounced(search);
  const { data, loading, error, reload } = useApi<any>(`/staff${qs({ search: debounced, staff_type: type, status })}`);
  const [params, setParams] = useSearchParams();
  const [adding, setAdding] = useState(false);
  const inviting = params.get('invite') === '1';
  const setInviting = (open: boolean) => setParams(open ? { invite: '1' } : {});
  const canManage = can(user, 'leadership');
  const pendingCount = (data?.staff || []).filter((s: any) => s.login_status === 'pending').length;

  return (
    <div>
      <PageHeader
        title="Staff"
        description={data ? `${data.staff.length} ${status === 'all' ? '' : status} staff members${pendingCount ? ` · ${pendingCount} invitation${pendingCount > 1 ? 's' : ''} pending` : ''}` : undefined}
        actions={
          canManage && (
            <>
              <Button variant="secondary" icon={<Plus className="h-4 w-4" />} onClick={() => setAdding(true)}>Add staff record</Button>
              <Button icon={<Send className="h-4 w-4" />} onClick={() => setInviting(true)}>Invite team</Button>
            </>
          )
        }
      />
      <div className="mb-4 grid gap-3 sm:grid-cols-[minmax(0,1fr)_180px_160px]">
        <SearchInput value={search} onChange={setSearch} placeholder="Search by name or staff number" />
        <Select value={type} onChange={(e) => setType(e.target.value)} aria-label="Staff type"><option value="">Teaching & support</option><option value="teaching">Teaching staff</option><option value="non_teaching">Support staff</option></Select>
        <Select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status">{['active', 'on_leave', 'suspended', 'exited', 'all'].map((s) => <option key={s} value={s}>{s === 'all' ? 'Any status' : titleCase(s)}</option>)}</Select>
      </div>
      <Card padded={false}>
        {loading && !data ? <Loading /> : error ? <div className="p-5"><ErrorState message={error} onRetry={reload} /></div> : !data.staff.length ? (
          <EmptyState icon={<Users className="h-5 w-5" />} title="No staff yet" description="Add teachers and support staff, and give them logins with the right role." action={canManage ? <Button onClick={() => setAdding(true)}>Add staff member</Button> : undefined} />
        ) : (
          <Table>
            <thead><tr><Th>Name</Th><Th>Role</Th><Th>Department</Th><Th>Contact</Th><Th>System access</Th>{'basic_salary' in data.staff[0] && <Th align="right">Basic pay</Th>}</tr></thead>
            <tbody>
              {data.staff.map((s: any) => (
                <Tr key={s.id} onClick={() => navigate(`/app/staff/${s.id}`)}>
                  <Td>
                    <div className="flex items-center gap-3">
                      <Avatar name={`${s.first_name} ${s.last_name}`} size={34} />
                      <div className="min-w-0">
                        <span className="block truncate font-medium text-ink">{s.first_name} {s.last_name}</span>
                        <span className="text-xs text-muted">{s.staff_id}{s.tsc_number ? ` · TSC ${s.tsc_number}` : ''}</span>
                      </div>
                    </div>
                  </Td>
                  <Td><span className="block">{s.job_title || (s.staff_type === 'teaching' ? 'Teacher' : 'Support staff')}</span>{s.class_teacher_of && <span className="text-xs text-muted">Class teacher · {s.class_teacher_of}</span>}</Td>
                  <Td className="text-muted">{s.department || '—'}</Td>
                  <Td><span className="block">{s.phone || '—'}</span><span className="text-xs text-muted">{s.email}</span></Td>
                  <Td>
                    {!s.login_role ? (
                      <Badge>No login</Badge>
                    ) : s.login_status === 'pending' ? (
                      <Badge tone="gold">Invited · {ROLE_LABELS[s.login_role as keyof typeof ROLE_LABELS] || s.login_role}</Badge>
                    ) : (
                      <Badge tone={s.login_status === 'active' ? 'green' : 'red'}>{ROLE_LABELS[s.login_role as keyof typeof ROLE_LABELS] || s.login_role}</Badge>
                    )}
                  </Td>
                  {'basic_salary' in s && <Td align="right">{s.basic_salary ? formatMoney(s.basic_salary, settings.currency) : '—'}</Td>}
                </Tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
      {adding && <StaffFormModal onClose={() => setAdding(false)} onSaved={(id) => navigate(`/app/staff/${id}`)} />}
      {inviting && <InviteTeamModal onClose={() => setInviting(false)} onDone={reload} />}
    </div>
  );
}

const LOGIN_ROLES = ['teacher', 'accountant', 'principal', 'deputy_principal', 'admin', 'board', 'librarian', 'nurse', 'staff'] as const;

function StaffFormModal({ staff, onClose, onSaved }: { staff?: any; onClose: () => void; onSaved: (id: string) => void }) {
  const editing = Boolean(staff);
  const toast = useToast();
  const { user } = useAuth();
  const fields = ['first_name', 'last_name', 'email', 'phone', 'gender', 'staff_type', 'job_title', 'department', 'specialization', 'employment_type', 'date_joined', 'national_id', 'tsc_number', 'qualifications', 'basic_salary', 'status', 'emergency_contact', 'staff_id'];
  const [form, setForm] = useState<Record<string, string>>(() =>
    Object.fromEntries(fields.map((f) => [f, staff ? (f === 'date_joined' && staff[f] ? String(staff[f]).slice(0, 10) : staff[f] ?? '') : f === 'staff_type' ? 'teaching' : f === 'employment_type' ? 'permanent' : f === 'status' ? 'active' : '']))
  );
  const [loginRole, setLoginRole] = useState('');
  const [created, setCreated] = useState<any>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const set = (k: string) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const showPay = can(user, 'finance');

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const payload: Record<string, any> = { ...form };
      if (!showPay) delete payload.basic_salary;
      if (editing) {
        await api.patch(`/staff/${staff.id}`, payload);
        toast('Staff record updated');
        onSaved(staff.id);
      } else {
        const data = await api.post('/staff', { ...payload, login_role: loginRole || undefined });
        if (data.invitation) setCreated(data);
        else {
          toast(`${form.first_name} added to staff`);
          onSaved(data.staff.id);
        }
      }
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  if (created) {
    return (
      <Modal open onClose={() => onSaved(created.staff.id)} title="Staff member added" footer={<Button onClick={() => onSaved(created.staff.id)}>Done</Button>}>
        <div className="space-y-4">
          <Notice tone="success">
            {created.staff.first_name} has been invited as <strong>{ROLE_LABELS[created.invitation.role as keyof typeof ROLE_LABELS]}</strong>. They’ll choose their own password from the link.
          </Notice>
          <InviteShare invitation={created.invitation} />
        </div>
      </Modal>
    );
  }

  return (
    <Modal open onClose={onClose} size="lg" title={editing ? `Edit ${staff.first_name} ${staff.last_name}` : 'Add a staff member'} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" form="staff-form" loading={saving}>{editing ? 'Save changes' : 'Add staff member'}</Button></>}>
      <form id="staff-form" onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
        <Field label="First name" required><Input value={form.first_name} onChange={set('first_name')} required /></Field>
        <Field label="Last name" required><Input value={form.last_name} onChange={set('last_name')} required /></Field>
        <Field label="Email" hint="Email or phone is needed to send a login invitation."><Input type="email" value={form.email} onChange={set('email')} /></Field>
        <Field label="Phone"><Input type="tel" value={form.phone} onChange={set('phone')} /></Field>
        <Field label="Staff type"><Select value={form.staff_type} onChange={set('staff_type')}><option value="teaching">Teaching</option><option value="non_teaching">Support / non-teaching</option></Select></Field>
        <Field label="Job title"><Input value={form.job_title} onChange={set('job_title')} placeholder="e.g. Head of Mathematics, Bursar, Driver" /></Field>
        <Field label="Department"><Input value={form.department} onChange={set('department')} /></Field>
        <Field label="Subjects / specialisation"><Input value={form.specialization} onChange={set('specialization')} /></Field>
        <Field label="Employment"><Select value={form.employment_type} onChange={set('employment_type')}>{[['permanent', 'Permanent'], ['contract', 'Contract'], ['part_time', 'Part-time'], ['bom', 'BOM'], ['intern', 'Intern'], ['volunteer', 'Volunteer']].map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select></Field>
        <Field label="Date joined"><Input type="date" value={form.date_joined} onChange={set('date_joined')} /></Field>
        <Field label="TSC number"><Input value={form.tsc_number} onChange={set('tsc_number')} /></Field>
        <Field label="National ID"><Input value={form.national_id} onChange={set('national_id')} /></Field>
        <Field label="Gender"><Select value={form.gender} onChange={set('gender')}><option value="">—</option><option value="female">Female</option><option value="male">Male</option></Select></Field>
        {showPay && <Field label="Basic monthly salary"><Input type="number" min={0} value={form.basic_salary} onChange={set('basic_salary')} /></Field>}
        <Field label="Emergency contact" className="sm:col-span-2"><Input value={form.emergency_contact} onChange={set('emergency_contact')} placeholder="Name and phone" /></Field>
        <Field label="Qualifications" className="sm:col-span-2"><Textarea value={form.qualifications} onChange={set('qualifications')} /></Field>
        {editing && <Field label="Status"><Select value={form.status} onChange={set('status')}>{['active', 'on_leave', 'suspended', 'exited'].map((s) => <option key={s} value={s}>{titleCase(s)}</option>)}</Select></Field>}
        {!editing && (
          <Field label="System access" className="sm:col-span-2" hint="Sends them a personal invitation link to set up their account.">
            <Select value={loginRole} onChange={(e) => setLoginRole(e.target.value)}>
              <option value="">No login for now</option>
              {LOGIN_ROLES.map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
            </Select>
          </Field>
        )}
        {error && <Notice tone="error" className="sm:col-span-2">{error}</Notice>}
      </form>
    </Modal>
  );
}

export function StaffProfile() {
  const { id } = useParams();
  const { user, settings } = useAuth();
  const { data, loading, error, reload } = useApi<any>(`/staff/${id}`);
  const [editing, setEditing] = useState(false);
  const [inviting, setInviting] = useState(false);
  const canManage = can(user, 'leadership');
  if (loading && !data) return <Loading />;
  if (error) return <ErrorState message={error} onRetry={reload} />;
  if (!data) return null;
  const s = data.staff;
  return (
    <div>
      <Link to="/app/staff" className="mb-4 inline-flex items-center gap-1.5 text-sm text-muted hover:text-ink"><ArrowLeft className="h-4 w-4" /> All staff</Link>
      <Card className="mb-6">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
          <Avatar name={`${s.first_name} ${s.last_name}`} size={68} />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-display text-2xl font-semibold text-ink">{s.first_name} {s.last_name}</h1>
              <Badge tone={statusTone(s.status)}>{titleCase(s.status)}</Badge>
            </div>
            <p className="mt-1 text-sm text-muted">{s.job_title || titleCase(s.staff_type)} · {s.staff_id}{s.department ? ` · ${s.department}` : ''}</p>
          </div>
          {canManage && (
            <div className="flex gap-2">
              {(!s.user_id || s.login_status === 'pending') && (
                <Button variant="secondary" icon={<Send className="h-4 w-4" />} onClick={() => setInviting(true)}>
                  {s.login_status === 'pending' ? 'Resend invitation' : 'Invite to sign in'}
                </Button>
              )}
              <Button variant="secondary" icon={<Pencil className="h-4 w-4" />} onClick={() => setEditing(true)}>Edit</Button>
            </div>
          )}
        </div>
      </Card>
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="Employment" />
          <KeyValue items={[
            ['Staff type', titleCase(s.staff_type)],
            ['Employment', titleCase(s.employment_type)],
            ['Date joined', formatDate(s.date_joined)],
            ['TSC number', s.tsc_number],
            ['National ID', s.national_id],
            ['Specialisation', s.specialization],
            ...(s.basic_salary !== undefined ? [['Basic salary', s.basic_salary ? formatMoney(s.basic_salary, settings.currency) : null] as [string, any]] : []),
            ['Qualifications', s.qualifications],
          ]} />
        </Card>
        <Card>
          <CardHeader title="Contact & access" />
          <KeyValue items={[
            ['Email', s.email],
            ['Phone', s.phone],
            ['Emergency contact', s.emergency_contact],
            ['System role', s.login_role ? `${ROLE_LABELS[s.login_role as keyof typeof ROLE_LABELS]}${s.login_status === 'pending' ? ' (invitation pending)' : ''}` : 'No login'],
            ['Last sign-in', s.last_login_at ? timeAgo(s.last_login_at) : 'Never'],
          ]} />
        </Card>
        <Card className="lg:col-span-2">
          <CardHeader title="Responsibilities" description="Positions held in the school. Each one adds the access the job needs." action={<Link to="/app/departments" className="text-xs font-semibold text-brand-700">Departments &amp; roles →</Link>} />
          {!data.positions?.length && !data.departments_led?.length && !data.class_teacher_of?.length ? (
            <p className="text-sm text-muted">No responsibilities assigned.</p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {data.positions?.map((p: any) => <Badge key={p.id} tone="purple">{p.label}</Badge>)}
              {data.departments_led?.map((d: any) => <Badge key={d.id} tone="blue">Head of {d.name}</Badge>)}
              {data.class_teacher_of?.map((c: any) => <Badge key={c.id} tone="green">Class teacher · {c.title}</Badge>)}
            </div>
          )}
        </Card>
        <Card className="lg:col-span-2">
          <CardHeader title="Teaching load" description={`${data.assignments.length} subject-class assignments`} />
          {!data.assignments.length ? <p className="text-sm text-muted">Not assigned to teach any subjects. Assign subjects from a class page.</p> : (
            <div className="flex flex-wrap gap-2">
              {data.assignments.map((a: any) => (
                <Link key={a.id} to={`/app/classes/${a.class_id}`} className="rounded-lg border border-line px-3 py-1.5 text-sm hover:border-brand-300">
                  <span className="font-medium">{a.subject_name}</span> <span className="text-muted">· {a.class_name}</span>
                </Link>
              ))}
            </div>
          )}
        </Card>
      </div>
      {editing && <StaffFormModal staff={s} onClose={() => setEditing(false)} onSaved={() => { setEditing(false); void reload(); }} />}
      {inviting && <StaffInviteModal staff={s} onClose={() => setInviting(false)} onDone={reload} />}
    </div>
  );
}

function StaffInviteModal({ staff, onClose, onDone }: { staff: any; onClose: () => void; onDone: () => void }) {
  const resending = staff.login_status === 'pending';
  const [role, setRole] = useState(staff.staff_type === 'teaching' ? 'teacher' : 'staff');
  const [result, setResult] = useState<any>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const submit = async () => {
    setSaving(true);
    setError('');
    try {
      setResult(await api.post(`/staff/${staff.id}/invite`, { role }));
      onDone();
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
      title={resending ? `Resend ${staff.first_name}’s invitation` : `Invite ${staff.first_name} to sign in`}
      footer={result ? <Button onClick={onClose}>Done</Button> : <><Button variant="secondary" onClick={onClose}>Cancel</Button><Button onClick={submit} loading={saving} icon={<Send className="h-4 w-4" />}>{resending ? 'Send a new link' : 'Send invitation'}</Button></>}
    >
      {result ? (
        <InviteShare invitation={result} />
      ) : (
        <div className="space-y-4">
          {!staff.email && !staff.phone && <Notice tone="warning">Add an email address or phone number to this staff record first.</Notice>}
          {resending ? (
            <p className="text-sm text-muted">The earlier link stops working and a new one is sent to {[staff.email, staff.phone].filter(Boolean).join(' and ')}.</p>
          ) : (
            <Field label="Role" hint={ROLE_HINTS[role]}>
              <Select value={role} onChange={(e) => setRole(e.target.value)}>{LOGIN_ROLES.map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}</Select>
            </Field>
          )}
          {error && <Notice tone="error">{error}</Notice>}
        </div>
      )}
    </Modal>
  );
}
