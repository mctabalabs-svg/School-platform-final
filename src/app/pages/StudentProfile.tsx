import { FormEvent, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { AlertTriangle, ArrowLeft, FileText, Pencil, Plus, Send, Trash2, UserPlus, Wallet } from 'lucide-react';
import { InviteShare } from '../InviteShare';
import { can, useAuth } from '../../lib/auth';
import { api } from '../../lib/api';
import { useApi } from '../../lib/useApi';
import { age, formatDate, formatMoney, fullName, titleCase } from '../../lib/format';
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
  LinkButton,
  Loading,
  Modal,
  Notice,
  Progress,
  Select,
  Table,
  Tabs,
  Td,
  Th,
  Tr,
  statusTone,
  useConfirm,
  useToast,
} from '../../ui';
import { StudentFormModal } from './StudentForm';
import { RecordPaymentModal } from './Finance';

type Tab = 'overview' | 'guardians' | 'attendance' | 'academics' | 'fees' | 'welfare';

export default function StudentProfile() {
  const { id } = useParams();
  const { user, settings } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const confirm = useConfirm();
  const { data, loading, error, reload } = useApi<any>(`/students/${id}`);
  const [tab, setTab] = useState<Tab>('overview');
  const [editing, setEditing] = useState(false);
  const canManage = can(user, 'leadership');
  const isStaff = can(user, 'staff');

  if (loading && !data) return <Loading />;
  if (error) return <ErrorState message={error} onRetry={reload} />;
  if (!data) return null;
  const s = data.student;
  const att = data.attendance;
  const attRate = Number(att.total) ? Math.round(((Number(att.present) + Number(att.late)) / Number(att.total)) * 1000) / 10 : null;

  const tabs: Array<{ id: Tab; label: string; count?: number }> = [
    { id: 'overview', label: 'Overview' },
    { id: 'guardians', label: 'Guardians', count: data.guardians.length },
    { id: 'attendance', label: 'Attendance' },
    { id: 'academics', label: 'Results' },
    { id: 'fees', label: 'Fees' },
    ...(isStaff ? [{ id: 'welfare' as Tab, label: 'Welfare', count: data.discipline.length + data.clinic.length }] : []),
  ];

  const remove = async () => {
    const ok = await confirm({
      title: `Delete ${s.first_name}’s record?`,
      message: 'This permanently removes the student, their marks and attendance. Students with fee records cannot be deleted — mark them as withdrawn instead.',
      confirmLabel: 'Delete permanently',
      danger: true,
    });
    if (ok === false) return;
    try {
      await api.del(`/students/${s.id}`);
      toast('Student deleted');
      navigate('/app/students');
    } catch (err: any) {
      toast(err.message, 'error');
    }
  };

  return (
    <div>
      <Link to={isStaff ? '/app/students' : '/app'} className="mb-4 inline-flex items-center gap-1.5 text-sm text-muted hover:text-ink">
        <ArrowLeft className="h-4 w-4" /> {isStaff ? 'All students' : 'Dashboard'}
      </Link>

      <Card className="mb-6">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
          <Avatar name={fullName(s)} src={s.avatar_url} size={72} />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-display text-2xl font-semibold text-ink">{fullName(s)}</h1>
              <Badge tone={statusTone(s.status)}>{titleCase(s.status)}</Badge>
              {s.boarding_status === 'boarder' && <Badge tone="purple">Boarder</Badge>}
            </div>
            <p className="mt-1 text-sm text-muted">
              {s.student_id} · {s.class_name || 'No class'} {s.gender && `· ${titleCase(s.gender)}`} {age(s.date_of_birth) !== null && `· ${age(s.date_of_birth)} years`}
            </p>
            {s.allergies && (
              <p className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-rose-50 px-2.5 py-1 text-xs font-medium text-rose-700">
                <AlertTriangle className="h-3.5 w-3.5" /> Allergies: {s.allergies}
              </p>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <LinkButton to={`/app/reports?student=${s.id}`} variant="secondary" icon={<FileText className="h-4 w-4" />}>
              Report card
            </LinkButton>
            {canManage && (
              <>
                <Button variant="secondary" icon={<Pencil className="h-4 w-4" />} onClick={() => setEditing(true)}>
                  Edit
                </Button>
                <Button variant="ghost" icon={<Trash2 className="h-4 w-4" />} onClick={remove} aria-label="Delete student" />
              </>
            )}
          </div>
        </div>
        <div className="mt-6 grid grid-cols-2 gap-4 border-t border-line pt-5 sm:grid-cols-4">
          <div>
            <p className="text-xs text-muted">Attendance</p>
            <p className="text-lg font-semibold tabular-nums">{attRate === null ? '—' : `${attRate}%`}</p>
          </div>
          <div>
            <p className="text-xs text-muted">Days absent</p>
            <p className="text-lg font-semibold tabular-nums">{att.absent}</p>
          </div>
          <div>
            <p className="text-xs text-muted">Fee balance</p>
            <p className={`text-lg font-semibold tabular-nums ${Number(s.balance) > 0 ? 'text-rose-700' : 'text-brand-700'}`}>{formatMoney(s.balance, settings.currency)}</p>
          </div>
          <div>
            <p className="text-xs text-muted">Admitted</p>
            <p className="text-lg font-semibold">{formatDate(s.admission_date)}</p>
          </div>
        </div>
      </Card>

      <Tabs tabs={tabs} value={tab} onChange={setTab} />

      {tab === 'overview' && (
        <div className="grid gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader title="Personal details" />
            <KeyValue
              items={[
                ['Date of birth', formatDate(s.date_of_birth)],
                ['Gender', titleCase(s.gender)],
                ['UPI / NEMIS', s.upi_number],
                ['Birth certificate', s.birth_certificate_no],
                ['Nationality', s.nationality],
                ['Religion', s.religion],
                ['Previous school', s.previous_school],
                ['Address', s.address],
              ]}
            />
          </Card>
          <Card>
            <CardHeader title="School logistics" />
            <KeyValue
              items={[
                ['Class', s.class_name],
                ['Class teacher', s.class_teacher_name],
                ['Day / boarding', s.boarding_status === 'boarder' ? 'Boarder' : 'Day scholar'],
                ['Dormitory', s.dormitory_name],
                ['Transport route', s.transport_route_name],
                ['Pick-up stop', s.transport_stop],
                ['Blood group', s.blood_group],
                ['Medical notes', s.medical_notes],
              ]}
            />
          </Card>
          {data.library_loans.length > 0 && (
            <Card className="lg:col-span-2">
              <CardHeader title="Library books on loan" />
              <ul className="divide-y divide-line text-sm">
                {data.library_loans.map((l: any) => (
                  <li key={l.id} className="flex justify-between py-2">
                    <span>{l.title}</span>
                    <span className={new Date(l.due_on) < new Date() ? 'font-semibold text-rose-700' : 'text-muted'}>Due {formatDate(l.due_on)}</span>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      )}

      {tab === 'guardians' && <GuardiansTab student={s} guardians={data.guardians} canManage={canManage} onChange={reload} />}
      {tab === 'attendance' && <AttendanceTab studentId={s.id} summary={att} rate={attRate} />}
      {tab === 'academics' && <ResultsTab results={data.results} studentId={s.id} />}
      {tab === 'fees' && <FeesTab student={s} />}
      {tab === 'welfare' && <WelfareTab discipline={data.discipline} clinic={data.clinic} />}

      {editing && (
        <StudentFormModal
          open
          student={s}
          onClose={() => setEditing(false)}
          onSaved={() => {
            setEditing(false);
            void reload();
          }}
        />
      )}
    </div>
  );
}

function GuardiansTab({ student, guardians, canManage, onChange }: { student: any; guardians: any[]; canManage: boolean; onChange: () => void }) {
  const toast = useToast();
  const confirm = useConfirm();
  const [adding, setAdding] = useState(false);
  const [inviting, setInviting] = useState<any>(null);
  return (
    <>
      <div className="grid gap-4 md:grid-cols-2">
        {guardians.map((g) => (
          <Card key={g.id}>
            <div className="flex items-start gap-3">
              <Avatar name={`${g.first_name} ${g.last_name}`} size={44} />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-semibold text-ink">
                    {g.first_name} {g.last_name}
                  </p>
                  {g.is_primary && <Badge tone="green">Primary</Badge>}
                  {g.login_status === 'active' && <Badge tone="blue">Using parent portal</Badge>}
                  {g.login_status === 'pending' && <Badge tone="gold">Invited</Badge>}
                </div>
                <p className="text-sm text-muted">{g.relationship}</p>
                <div className="mt-3 space-y-1 text-sm">
                  <a href={`tel:${g.phone}`} className="block text-ink hover:text-brand-700">{g.phone}</a>
                  {g.email && <a href={`mailto:${g.email}`} className="block text-muted hover:text-brand-700">{g.email}</a>}
                  {g.occupation && <p className="text-muted">{g.occupation}</p>}
                </div>
              </div>
            </div>
            {canManage && (
              <div className="mt-4 flex flex-wrap gap-2 border-t border-line pt-4">
                {g.login_status !== 'active' && (
                  <Button size="sm" variant="secondary" icon={<Send className="h-3.5 w-3.5" />} onClick={() => setInviting(g)}>
                    {g.login_status === 'pending' ? 'Resend invitation' : 'Invite to parent portal'}
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={async () => {
                    const ok = await confirm({ title: 'Unlink this guardian?', message: `${g.first_name} will no longer see ${student.first_name}’s records.`, danger: true, confirmLabel: 'Unlink' });
                    if (ok === false) return;
                    await api.del(`/students/${student.id}/guardians/${g.id}`);
                    toast('Guardian unlinked');
                    onChange();
                  }}
                >
                  Unlink
                </Button>
              </div>
            )}
          </Card>
        ))}
        {canManage && (
          <button type="button" onClick={() => setAdding(true)} className="flex min-h-[160px] flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-line text-sm font-semibold text-muted hover:border-brand-300 hover:text-brand-700">
            <UserPlus className="h-5 w-5" /> Add a guardian
          </button>
        )}
      </div>
      {!guardians.length && !canManage && <EmptyState title="No guardians recorded" />}
      {adding && <AddGuardianModal studentId={student.id} onClose={() => setAdding(false)} onDone={onChange} />}
      {inviting && <InviteGuardianModal guardian={inviting} onClose={() => setInviting(null)} onDone={onChange} />}
    </>
  );
}

function AddGuardianModal({ studentId, onClose, onDone }: { studentId: string; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [form, setForm] = useState({ first_name: '', last_name: '', phone: '', email: '', occupation: '', national_id: '', relationship: 'Mother', is_primary: false });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const set = (k: string) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      await api.post(`/students/${studentId}/guardians`, form);
      toast('Guardian added');
      onDone();
      onClose();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };
  return (
    <Modal open onClose={onClose} title="Add a guardian" footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" form="guardian-form" loading={saving}>Add guardian</Button></>}>
      <form id="guardian-form" onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
        <Field label="First name" required><Input value={form.first_name} onChange={set('first_name')} required /></Field>
        <Field label="Last name" required><Input value={form.last_name} onChange={set('last_name')} required /></Field>
        <Field label="Phone" required hint="If this phone already belongs to a guardian, they will be linked instead."><Input type="tel" value={form.phone} onChange={set('phone')} required /></Field>
        <Field label="Relationship">
          <Select value={form.relationship} onChange={set('relationship')}>
            {['Mother', 'Father', 'Guardian', 'Grandparent', 'Sponsor', 'Other'].map((r) => <option key={r}>{r}</option>)}
          </Select>
        </Field>
        <Field label="Email"><Input type="email" value={form.email} onChange={set('email')} /></Field>
        <Field label="Occupation"><Input value={form.occupation} onChange={set('occupation')} /></Field>
        <Field label="National ID"><Input value={form.national_id} onChange={set('national_id')} /></Field>
        <label className="flex items-center gap-2 self-end pb-2 text-sm">
          <input type="checkbox" checked={form.is_primary} onChange={(e) => setForm((f) => ({ ...f, is_primary: e.target.checked }))} className="h-4 w-4 accent-brand-600" />
          Primary contact
        </label>
        {error && <Notice tone="error" className="sm:col-span-2">{error}</Notice>}
      </form>
    </Modal>
  );
}

export function InviteGuardianModal({ guardian, onClose, onDone }: { guardian: any; onClose: () => void; onDone: () => void }) {
  const pending = guardian.login_status === 'pending';
  const [email, setEmail] = useState(guardian.email || '');
  const [result, setResult] = useState<any>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const submit = async () => {
    setSaving(true);
    setError('');
    try {
      const data = await api.post(`/guardians/${guardian.id}/invite`, email && email !== guardian.email ? { email } : {});
      setResult(data);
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
      title={pending ? `Resend ${guardian.first_name}’s invitation` : `Invite ${guardian.first_name} to the parent portal`}
      footer={result ? <Button onClick={onClose}>Done</Button> : <><Button variant="secondary" onClick={onClose}>Cancel</Button><Button onClick={submit} loading={saving} icon={<Send className="h-4 w-4" />}>{pending ? 'Send a new link' : 'Send invitation'}</Button></>}
    >
      {result ? (
        <InviteShare invitation={result} />
      ) : (
        <div className="space-y-4">
          <p className="text-sm text-muted">
            {guardian.first_name} will get a personal link by SMS{guardian.email || email ? ' and email' : ''} to set up their account. They’ll see fees, results, attendance and
            announcements for their children, and can pay fees by M-Pesa. They can sign in with their phone number ({guardian.phone}).
          </p>
          {!pending && (
            <Field label="Email (optional)" hint="Adds email as a second way to sign in and receive notices.">
              <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
            </Field>
          )}
          {error && <Notice tone="error">{error}</Notice>}
        </div>
      )}
    </Modal>
  );
}

function AttendanceTab({ studentId, summary, rate }: { studentId: string; summary: any; rate: number | null }) {
  const { data, loading } = useApi<any>(`/attendance/student/${studentId}`);
  return (
    <div className="grid gap-6 lg:grid-cols-[280px_1fr]">
      <Card>
        <CardHeader title="Summary" />
        <p className="text-3xl font-semibold tabular-nums">{rate === null ? '—' : `${rate}%`}</p>
        <Progress value={rate || 0} className="mt-3" />
        <dl className="mt-5 space-y-2 text-sm">
          {[['Present', summary.present, 'green'], ['Late', summary.late, 'gold'], ['Absent', summary.absent, 'red'], ['Excused', summary.excused, 'blue']].map(([k, v, t]) => (
            <div key={k as string} className="flex justify-between">
              <dt><Badge tone={t as any}>{k}</Badge></dt>
              <dd className="font-semibold tabular-nums">{v}</dd>
            </div>
          ))}
        </dl>
      </Card>
      <Card padded={false}>
        {loading ? <Loading /> : !data?.records.length ? <EmptyState title="No attendance recorded yet" /> : (
          <Table>
            <thead><tr><Th>Date</Th><Th>Class</Th><Th>Status</Th><Th>Remarks</Th></tr></thead>
            <tbody>
              {data.records.map((r: any, i: number) => (
                <Tr key={i}>
                  <Td>{formatDate(r.date, { weekday: 'short', day: 'numeric', month: 'short' })}</Td>
                  <Td className="text-muted">{r.class_name}</Td>
                  <Td><Badge tone={statusTone(r.status)}>{titleCase(r.status)}</Badge></Td>
                  <Td className="text-muted">{r.remarks || '—'}</Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </div>
  );
}

function ResultsTab({ results, studentId }: { results: any[]; studentId: string }) {
  return (
    <Card padded={false}>
      <div className="flex items-center justify-between border-b border-line px-5 py-4">
        <h3 className="text-sm font-semibold">Latest results</h3>
        <LinkButton to={`/app/reports?student=${studentId}`} size="sm" variant="secondary">Full report card</LinkButton>
      </div>
      {!results.length ? <EmptyState title="No results yet" /> : (
        <Table>
          <thead><tr><Th>Assessment</Th><Th>Subject</Th><Th align="right">Score</Th><Th>Grade</Th><Th>Comment</Th></tr></thead>
          <tbody>
            {results.map((r) => (
              <Tr key={r.id}>
                <Td className="font-medium">{r.assessment_title}</Td>
                <Td className="text-muted">{r.subject_name}</Td>
                <Td align="right">{Number(r.percentage).toFixed(0)}%</Td>
                <Td><Badge tone={Number(r.percentage) >= 70 ? 'green' : Number(r.percentage) >= 40 ? 'gold' : 'red'}>{r.grade_letter}{r.cbc_rating ? ` · ${r.cbc_rating}` : ''}</Badge></Td>
                <Td className="max-w-xs truncate text-muted">{r.teacher_comment || '—'}</Td>
              </Tr>
            ))}
          </tbody>
        </Table>
      )}
    </Card>
  );
}

function FeesTab({ student }: { student: any }) {
  const { user, settings } = useAuth();
  const { data, loading, reload } = useApi<any>(`/statement/${student.id}`);
  const [paying, setPaying] = useState(false);
  const canRecord = can(user, 'finance');
  return (
    <Card padded={false}>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-4">
        <div>
          <h3 className="text-sm font-semibold">Fee statement</h3>
          <p className="text-xs text-muted">Balance: <strong className="text-ink">{formatMoney(data?.student.balance, settings.currency)}</strong></p>
        </div>
        <div className="flex gap-2">
          <LinkButton to={`/app/statements/${student.id}`} size="sm" variant="secondary">Printable statement</LinkButton>
          {canRecord && <Button size="sm" icon={<Plus className="h-3.5 w-3.5" />} onClick={() => setPaying(true)}>Record payment</Button>}
          {user?.role === 'parent' && <LinkButton to={`/app/fees?student=${student.id}`} size="sm" variant="gold" icon={<Wallet className="h-3.5 w-3.5" />}>Pay now</LinkButton>}
        </div>
      </div>
      {loading ? <Loading /> : !data?.lines.length ? <EmptyState title="No invoices or payments yet" /> : (
        <Table>
          <thead><tr><Th>Date</Th><Th>Reference</Th><Th>Description</Th><Th align="right">Billed</Th><Th align="right">Paid</Th><Th align="right">Balance</Th></tr></thead>
          <tbody>
            {data.lines.map((l: any) => (
              <Tr key={l.id}>
                <Td>{formatDate(l.date)}</Td>
                <Td>{l.type === 'payment' ? <Link to={`/app/receipts/${l.id}`} className="font-medium text-brand-700 hover:underline">{l.reference}</Link> : <span className="text-muted">{l.reference}</span>}</Td>
                <Td>{l.description}</Td>
                <Td align="right">{Number(l.debit) ? formatMoney(l.debit, settings.currency) : ''}</Td>
                <Td align="right" className="text-brand-700">{Number(l.credit) ? formatMoney(l.credit, settings.currency) : ''}</Td>
                <Td align="right" className="font-semibold">{formatMoney(l.balance, settings.currency)}</Td>
              </Tr>
            ))}
          </tbody>
        </Table>
      )}
      {paying && <RecordPaymentModal student={student} onClose={() => setPaying(false)} onDone={reload} />}
    </Card>
  );
}

function WelfareTab({ discipline, clinic }: { discipline: any[]; clinic: any[] }) {
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Card>
        <CardHeader title="Discipline" action={<LinkButton to="/app/welfare" size="sm" variant="ghost">Open register</LinkButton>} />
        {!discipline.length ? <p className="text-sm text-muted">No incidents recorded.</p> : (
          <ul className="space-y-3">
            {discipline.map((d) => (
              <li key={d.id} className="rounded-xl border border-line p-3 text-sm">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold">{d.category}</span>
                  <Badge tone={d.severity === 'major' ? 'red' : d.severity === 'moderate' ? 'gold' : 'neutral'}>{d.severity}</Badge>
                </div>
                <p className="mt-1 text-muted">{d.description}</p>
                {d.action_taken && <p className="mt-1 text-xs text-muted">Action: {d.action_taken}</p>}
                <p className="mt-1 text-xs text-slate-400">{formatDate(d.incident_date)} · {d.reported_by}</p>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Card>
        <CardHeader title="Clinic visits" />
        {!clinic.length ? <p className="text-sm text-muted">No clinic visits recorded.</p> : (
          <ul className="space-y-3">
            {clinic.map((c) => (
              <li key={c.id} className="rounded-xl border border-line p-3 text-sm">
                <p className="font-semibold">{c.complaint}</p>
                {c.treatment && <p className="mt-1 text-muted">{c.treatment}</p>}
                <p className="mt-1 text-xs text-slate-400">{formatDate(c.visit_date)} · {c.attended_by}{c.sent_home ? ' · sent home' : ''}{c.referred ? ' · referred' : ''}</p>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
