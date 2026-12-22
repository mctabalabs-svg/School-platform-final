import { FormEvent, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CalendarCheck, KeyRound, Plus, Save, Send, ShieldCheck, Trash2 } from 'lucide-react';
import { InviteShare } from '../InviteShare';
import { InviteTeamModal } from './People';
import { ROLE_LABELS, Role, useAuth } from '../../lib/auth';
import { api, qs } from '../../lib/api';
import { useApi, useDebounced } from '../../lib/useApi';
import { formatDate, formatDateTime, timeAgo, titleCase } from '../../lib/format';
import { Avatar, Badge, Button, Card, CardHeader, Checkbox, EmptyState, Field, Input, Loading, Modal, Notice, PageHeader, SearchInput, Select, Table, Tabs, Td, Textarea, Th, Tr, statusTone, useConfirm, useToast } from '../../ui';

type Tab = 'profile' | 'academic' | 'grading' | 'users' | 'preferences' | 'audit';

export default function Settings() {
  const [params, setParams] = useSearchParams();
  const tab = (params.get('tab') as Tab) || 'profile';
  return (
    <div>
      <PageHeader title="Settings" description="School profile, calendar, grading, users and preferences." />
      <Tabs
        tabs={[
          { id: 'profile', label: 'School profile' },
          { id: 'academic', label: 'Academic calendar' },
          { id: 'grading', label: 'Grading' },
          { id: 'users', label: 'Users & access' },
          { id: 'preferences', label: 'Payments & preferences' },
          { id: 'audit', label: 'Audit log' },
        ]}
        value={tab}
        onChange={(t) => setParams({ tab: t })}
      />
      {tab === 'profile' && <ProfileSettings />}
      {tab === 'academic' && <AcademicCalendar />}
      {tab === 'grading' && <GradingScale />}
      {tab === 'users' && <Users />}
      {tab === 'preferences' && <Preferences />}
      {tab === 'audit' && <AuditLog />}
    </div>
  );
}

function useSettingsForm(keys: string[]) {
  const { data, reload } = useApi<any>('/settings');
  const { refresh } = useAuth();
  const toast = useToast();
  const [form, setForm] = useState<Record<string, any>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    if (data) setForm(Object.fromEntries(keys.map((k) => [k, data.settings[k] ?? ''])));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);
  const save = async (e?: FormEvent, extra: Record<string, any> = {}) => {
    e?.preventDefault();
    setSaving(true);
    setError('');
    try {
      await api.put('/settings', { ...form, ...extra });
      toast('Settings saved');
      await refresh();
      void reload();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };
  const bind = (k: string) => ({ value: form[k] ?? '', onChange: (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value })) });
  return { data, form, setForm, save, saving, error, bind };
}

function ProfileSettings() {
  const s = useSettingsForm(['school_name', 'motto', 'phone', 'email', 'website', 'address', 'logo_url', 'curriculum', 'country', 'currency', 'timezone']);
  if (!s.data) return <Loading />;
  return (
    <form onSubmit={s.save} className="grid gap-6 xl:grid-cols-[1fr_320px]">
      <Card>
        <CardHeader title="School details" description="Shown on report cards, receipts, statements and your admissions page." />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="School name" required className="sm:col-span-2"><Input {...s.bind('school_name')} required /></Field>
          <Field label="Motto" className="sm:col-span-2"><Input {...s.bind('motto')} /></Field>
          <Field label="Phone"><Input type="tel" {...s.bind('phone')} /></Field>
          <Field label="Email"><Input type="email" {...s.bind('email')} /></Field>
          <Field label="Website"><Input {...s.bind('website')} placeholder="https://" /></Field>
          <Field label="Curriculum"><Select {...s.bind('curriculum')}>{['CBC', '8-4-4', 'IGCSE', 'IB', 'American', 'Other'].map((c) => <option key={c}>{c}</option>)}</Select></Field>
          <Field label="Postal / physical address" className="sm:col-span-2"><Textarea {...s.bind('address')} /></Field>
          <Field label="Country"><Input {...s.bind('country')} /></Field>
          <Field label="Currency"><Select {...s.bind('currency')}>{['KES', 'UGX', 'TZS', 'RWF', 'NGN', 'GHS', 'ZAR', 'USD', 'GBP', 'EUR'].map((c) => <option key={c}>{c}</option>)}</Select></Field>
        </div>
        {s.error && <Notice tone="error" className="mt-4">{s.error}</Notice>}
        <div className="mt-5 flex justify-end"><Button type="submit" loading={s.saving} icon={<Save className="h-4 w-4" />}>Save changes</Button></div>
      </Card>
      <Card className="h-fit">
        <CardHeader title="Logo" />
        <div className="flex h-32 items-center justify-center rounded-xl border border-dashed border-line bg-paper">
          {s.form.logo_url ? <img src={s.form.logo_url} alt="School logo preview" className="max-h-24 max-w-[80%] object-contain" /> : <span className="text-xs text-muted">No logo yet</span>}
        </div>
        <Field label="Logo image URL" className="mt-4" hint="A secure (https) link to a PNG or SVG, ideally square."><Input {...s.bind('logo_url')} placeholder="https://…/logo.png" /></Field>
      </Card>
    </form>
  );
}

function AcademicCalendar() {
  const toast = useToast();
  const { data, loading, reload } = useApi<any>('/academic-years');
  const [addingYear, setAddingYear] = useState(false);
  const [editingTerm, setEditingTerm] = useState<any>(null);
  if (loading && !data) return <Loading />;
  const activate = async (id: string) => {
    await api.post(`/terms/${id}/activate`);
    toast('Current term updated');
    void reload();
  };
  return (
    <div className="space-y-6">
      <div className="flex justify-end"><Button icon={<Plus className="h-4 w-4" />} onClick={() => setAddingYear(true)}>New academic year</Button></div>
      {data.years.map((y: any) => (
        <Card key={y.id} padded={false}>
          <div className="flex items-center justify-between border-b border-line px-5 py-4">
            <div>
              <h3 className="font-semibold">{y.name} {y.is_current && <Badge tone="green" className="ml-2">Current year</Badge>}</h3>
              <p className="text-xs text-muted">{formatDate(y.start_date)} – {formatDate(y.end_date)}</p>
            </div>
          </div>
          <Table>
            <thead><tr><Th>Term</Th><Th>Opens</Th><Th>Closes</Th><Th>Status</Th><Th /></tr></thead>
            <tbody>
              {data.terms.filter((t: any) => t.academic_year_id === y.id || (!t.academic_year_id && t.academic_year === y.name)).map((t: any) => (
                <Tr key={t.id}>
                  <Td className="font-medium">{t.name}</Td>
                  <Td>{formatDate(t.start_date)}</Td>
                  <Td>{formatDate(t.end_date)}</Td>
                  <Td>{t.is_active ? <Badge tone="green">Current term</Badge> : <span className="text-xs text-muted">—</span>}</Td>
                  <Td align="right">
                    <div className="flex justify-end gap-1">
                      <Button size="sm" variant="ghost" onClick={() => setEditingTerm(t)}>Edit dates</Button>
                      {!t.is_active && <Button size="sm" variant="secondary" icon={<CalendarCheck className="h-3.5 w-3.5" />} onClick={() => activate(t.id)}>Make current</Button>}
                    </div>
                  </Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        </Card>
      ))}
      {!data.years.length && <Card><EmptyState title="No academic years yet" action={<Button onClick={() => setAddingYear(true)}>Create one</Button>} /></Card>}
      <Notice tone="info">The current term is used for new attendance records, assessments and fee structures. Switch it at the start of each term.</Notice>
      {addingYear && <YearModal onClose={() => setAddingYear(false)} onDone={reload} />}
      {editingTerm && <TermModal term={editingTerm} onClose={() => setEditingTerm(null)} onDone={reload} />}
    </div>
  );
}

function YearModal({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const next = new Date().getFullYear() + (new Date().getMonth() > 8 ? 1 : 0);
  const [form, setForm] = useState({ name: String(next), start_date: `${next}-01-06`, end_date: `${next}-11-28`, is_current: false });
  const [terms, setTerms] = useState([
    { name: `Term 1 ${next}`, start_date: `${next}-01-06`, end_date: `${next}-04-04` },
    { name: `Term 2 ${next}`, start_date: `${next}-04-28`, end_date: `${next}-08-01` },
    { name: `Term 3 ${next}`, start_date: `${next}-08-25`, end_date: `${next}-11-28` },
  ]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      await api.post('/academic-years', { ...form, terms });
      toast('Academic year created');
      onDone();
      onClose();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };
  return (
    <Modal open onClose={onClose} size="lg" title="New academic year" footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" form="year-form" loading={saving}>Create year</Button></>}>
      <form id="year-form" onSubmit={submit} className="space-y-5">
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Name" required><Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required /></Field>
          <Field label="Starts" required><Input type="date" value={form.start_date} onChange={(e) => setForm({ ...form, start_date: e.target.value })} required /></Field>
          <Field label="Ends" required><Input type="date" value={form.end_date} onChange={(e) => setForm({ ...form, end_date: e.target.value })} required /></Field>
        </div>
        <div>
          <p className="mb-2 text-xs font-semibold text-ink/80">Terms</p>
          <div className="space-y-2">
            {terms.map((t, i) => (
              <div key={i} className="grid grid-cols-[1fr_150px_150px_auto] items-center gap-2">
                <Input value={t.name} onChange={(e) => setTerms(terms.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} aria-label="Term name" />
                <Input type="date" value={t.start_date} onChange={(e) => setTerms(terms.map((x, j) => (j === i ? { ...x, start_date: e.target.value } : x)))} aria-label="Opens" />
                <Input type="date" value={t.end_date} onChange={(e) => setTerms(terms.map((x, j) => (j === i ? { ...x, end_date: e.target.value } : x)))} aria-label="Closes" />
                <Button size="sm" variant="ghost" aria-label="Remove term" icon={<Trash2 className="h-3.5 w-3.5" />} onClick={() => setTerms(terms.filter((_, j) => j !== i))} />
              </div>
            ))}
          </div>
          <Button size="sm" variant="secondary" className="mt-2" icon={<Plus className="h-3.5 w-3.5" />} onClick={() => setTerms([...terms, { name: `Term ${terms.length + 1} ${form.name}`, start_date: '', end_date: '' }])}>Add term</Button>
        </div>
        <Checkbox label="Make this the current academic year" checked={form.is_current} onChange={(v) => setForm({ ...form, is_current: v })} />
        {error && <Notice tone="error">{error}</Notice>}
      </form>
    </Modal>
  );
}

function TermModal({ term, onClose, onDone }: { term: any; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [form, setForm] = useState({ name: term.name, start_date: term.start_date ? String(term.start_date).slice(0, 10) : '', end_date: term.end_date ? String(term.end_date).slice(0, 10) : '' });
  const [saving, setSaving] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api.patch(`/terms/${term.id}`, form);
      toast('Term updated');
      onDone();
      onClose();
    } catch (err: any) {
      toast(err.message, 'error');
    } finally {
      setSaving(false);
    }
  };
  return (
    <Modal open onClose={onClose} size="sm" title="Edit term" footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" form="term-form" loading={saving}>Save</Button></>}>
      <form id="term-form" onSubmit={submit} className="space-y-4">
        <Field label="Name"><Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
        <Field label="Opens"><Input type="date" value={form.start_date} onChange={(e) => setForm({ ...form, start_date: e.target.value })} /></Field>
        <Field label="Closes"><Input type="date" value={form.end_date} onChange={(e) => setForm({ ...form, end_date: e.target.value })} /></Field>
      </form>
    </Modal>
  );
}

function GradingScale() {
  const s = useSettingsForm(['grading_scale']);
  const scale: any[] = Array.isArray(s.form.grading_scale) ? s.form.grading_scale : [];
  const update = (i: number, key: string, value: any) => s.setForm((f) => ({ ...f, grading_scale: scale.map((b, j) => (j === i ? { ...b, [key]: value } : b)) }));
  if (!s.data) return <Loading />;
  return (
    <Card className="max-w-3xl">
      <CardHeader title="Grading scale" description="Maps percentage scores to letter grades, CBC performance levels and report-card remarks." />
      <div className="space-y-2">
        <div className="grid grid-cols-[110px_90px_110px_1fr_auto] gap-2 px-1 text-[11px] font-semibold uppercase text-muted"><span>From (%)</span><span>Grade</span><span>CBC level</span><span>Remark</span><span /></div>
        {scale.map((b, i) => (
          <div key={i} className="grid grid-cols-[110px_90px_110px_1fr_auto] items-center gap-2">
            <Input type="number" min={0} max={100} value={b.min} onChange={(e) => update(i, 'min', Number(e.target.value))} aria-label="Minimum percentage" />
            <Input value={b.grade} onChange={(e) => update(i, 'grade', e.target.value)} aria-label="Grade" />
            <Select value={b.cbc || ''} onChange={(e) => update(i, 'cbc', e.target.value || null)} aria-label="CBC level"><option value="">—</option>{['EE', 'ME', 'AE', 'BE'].map((c) => <option key={c}>{c}</option>)}</Select>
            <Input value={b.remark || ''} onChange={(e) => update(i, 'remark', e.target.value)} aria-label="Remark" />
            <Button size="sm" variant="ghost" aria-label="Remove band" icon={<Trash2 className="h-3.5 w-3.5" />} onClick={() => s.setForm((f) => ({ ...f, grading_scale: scale.filter((_, j) => j !== i) }))} />
          </div>
        ))}
        <Button size="sm" variant="secondary" icon={<Plus className="h-3.5 w-3.5" />} onClick={() => s.setForm((f) => ({ ...f, grading_scale: [...scale, { min: 0, grade: '', cbc: null, remark: '' }] }))}>Add band</Button>
      </div>
      <Notice tone="info" className="mt-5">EE = Exceeding expectations · ME = Meeting expectations · AE = Approaching expectations · BE = Below expectations. One band must start at 0%.</Notice>
      {s.error && <Notice tone="error" className="mt-4">{s.error}</Notice>}
      <div className="mt-5 flex justify-end"><Button onClick={() => s.save(undefined, { grading_scale: scale.map((b) => ({ ...b, cbc: b.cbc || undefined })) })} loading={s.saving} icon={<Save className="h-4 w-4" />}>Save scale</Button></div>
    </Card>
  );
}

const ASSIGNABLE: Role[] = ['admin', 'principal', 'deputy_principal', 'teacher', 'accountant', 'librarian', 'nurse', 'staff', 'parent', 'student'];

function Users() {
  const { user } = useAuth();
  const toast = useToast();
  const confirm = useConfirm();
  const { data, loading, reload } = useApi<any>('/users');
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'pending' | 'staff' | 'parents'>('all');
  const [shared, setShared] = useState<{ title: string; invitation: any } | null>(null);
  const [inviting, setInviting] = useState(false);
  const all = data?.users || [];
  const pendingCount = all.filter((u: any) => u.status === 'pending').length;
  const rows = all
    .filter((u: any) => filter === 'all' || (filter === 'pending' ? u.status === 'pending' : filter === 'parents' ? u.role === 'parent' : !['parent', 'student'].includes(u.role)))
    .filter((u: any) => !search || `${u.first_name} ${u.last_name} ${u.email || ''} ${u.phone || ''} ${u.role}`.toLowerCase().includes(search.toLowerCase()));

  const change = async (u: any, values: Record<string, string>) => {
    try {
      await api.patch(`/users/${u.id}`, values);
      toast('Account updated');
      void reload();
    } catch (e: any) {
      toast(e.message, 'error');
    }
  };
  const resend = async (u: any) => {
    try {
      const invitation = await api.post(`/users/${u.id}/resend-invite`);
      setShared({ title: `New invitation for ${u.first_name}`, invitation });
      void reload();
    } catch (e: any) {
      toast(e.message, 'error');
    }
  };
  const resetLink = async (u: any) => {
    const ok = await confirm({
      title: `Send ${u.first_name} a password reset link?`,
      message: 'They’ll get a one-time link to choose a new password. Their current password keeps working until they use it.',
      confirmLabel: 'Send reset link',
    });
    if (ok === false) return;
    try {
      const result = await api.post(`/users/${u.id}/reset-password`);
      setShared({ title: `Password reset for ${u.first_name}`, invitation: result });
    } catch (e: any) {
      toast(e.message, 'error');
    }
  };

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <SearchInput value={search} onChange={setSearch} placeholder="Search by name, email or phone" className="max-w-sm flex-1" />
        <Select value={filter} onChange={(e) => setFilter(e.target.value as any)} className="w-48" aria-label="Filter accounts">
          <option value="all">All accounts</option>
          <option value="pending">Invitations pending ({pendingCount})</option>
          <option value="staff">Staff</option>
          <option value="parents">Parents</option>
        </Select>
        <Button className="ml-auto" icon={<Send className="h-4 w-4" />} onClick={() => setInviting(true)}>Invite team</Button>
      </div>
      <Notice tone="info" className="mb-4">
        People join by invitation: staff from <strong>Invite team</strong>, parents automatically when you enrol a learner (or from Parents &amp; guardians). Each link is personal, works once and expires after 7 days.
      </Notice>
      <Card padded={false}>
        {loading && !data ? <Loading /> : !rows.length ? <EmptyState title="No accounts match" /> : (
          <Table>
            <thead><tr><Th>Account</Th><Th>Role</Th><Th>Status</Th><Th>Last sign-in</Th><Th /></tr></thead>
            <tbody>
              {rows.map((u: any) => {
                const self = u.id === user?.id;
                const pending = u.status === 'pending';
                return (
                  <Tr key={u.id}>
                    <Td>
                      <div className="flex items-center gap-3">
                        <Avatar name={`${u.first_name} ${u.last_name}`} size={32} />
                        <div className="min-w-0">
                          <span className="block font-medium">{u.first_name} {u.last_name}{self && <span className="ml-1 text-xs text-muted">(you)</span>}</span>
                          <span className="block truncate text-xs text-muted">{[u.email, u.phone].filter(Boolean).join(' · ')}</span>
                        </div>
                      </div>
                    </Td>
                    <Td>
                      {self ? ROLE_LABELS[u.role as Role] : (
                        <Select value={u.role} onChange={(e) => change(u, { role: e.target.value })} className="h-9 max-w-[180px] text-xs" aria-label="Role">
                          {ASSIGNABLE.map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
                        </Select>
                      )}
                    </Td>
                    <Td>
                      {pending ? (
                        <span>
                          <Badge tone="gold">Invited</Badge>
                          <span className="mt-0.5 block text-[11px] text-muted">{u.invited_at ? `${timeAgo(u.invited_at)}${u.invited_by ? ` by ${u.invited_by}` : ''}` : ''}</span>
                        </span>
                      ) : (
                        <Badge tone={statusTone(u.status)}>{titleCase(u.status)}</Badge>
                      )}
                    </Td>
                    <Td className="text-muted">{u.last_login_at ? timeAgo(u.last_login_at) : 'Never'}</Td>
                    <Td align="right">
                      {!self && (
                        <div className="flex justify-end gap-1">
                          {pending ? (
                            <Button size="sm" variant="secondary" icon={<Send className="h-3.5 w-3.5" />} onClick={() => resend(u)}>Resend</Button>
                          ) : (
                            <Button size="sm" variant="ghost" icon={<KeyRound className="h-3.5 w-3.5" />} onClick={() => resetLink(u)}>Reset link</Button>
                          )}
                          <Button size="sm" variant="ghost" className={u.status !== 'suspended' ? 'text-rose-700' : ''} onClick={() => change(u, { status: u.status === 'suspended' ? 'active' : 'suspended' })}>
                            {u.status === 'suspended' ? 'Reactivate' : 'Suspend'}
                          </Button>
                        </div>
                      )}
                    </Td>
                  </Tr>
                );
              })}
            </tbody>
          </Table>
        )}
      </Card>
      {shared && (
        <Modal open onClose={() => setShared(null)} title={shared.title} footer={<Button onClick={() => setShared(null)}>Done</Button>}>
          <InviteShare invitation={shared.invitation} />
        </Modal>
      )}
      {inviting && <InviteTeamModal onClose={() => setInviting(false)} onDone={reload} />}
    </div>
  );
}

function Preferences() {
  const { school } = useAuth();
  const s = useSettingsForm(['mpesa_paybill', 'bank_details', 'admissions_open', 'admission_prefix', 'invoice_prefix', 'receipt_prefix', 'library_loan_days', 'library_daily_fine']);
  if (!s.data) return <Loading />;
  return (
    <form onSubmit={(e) => s.save(e, { admissions_open: s.form.admissions_open !== false && s.form.admissions_open !== 'false', library_loan_days: Number(s.form.library_loan_days) || 14, library_daily_fine: Number(s.form.library_daily_fine) || 0 })} className="grid gap-6 xl:grid-cols-2">
      <Card>
        <CardHeader title="How parents pay" description="Shown in the parent portal next to the M-Pesa button." />
        <div className="space-y-4">
          <Field label="M-Pesa paybill / till"><Input {...s.bind('mpesa_paybill')} placeholder="e.g. 522522 · Account: admission number" /></Field>
          <Field label="Bank details"><Textarea {...s.bind('bank_details')} placeholder="Bank, account name, account number, branch" /></Field>
        </div>
      </Card>
      <Card>
        <CardHeader title="Online admissions" />
        <Checkbox label="Accept applications through your public admissions page" checked={s.form.admissions_open !== false && s.form.admissions_open !== 'false'} onChange={(v) => s.setForm((f) => ({ ...f, admissions_open: v }))} />
        {school?.slug && <p className="mt-3 text-xs text-muted">Your page: <a href={`/apply/${school.slug}`} target="_blank" rel="noreferrer" className="font-semibold text-brand-700">{window.location.origin}/apply/{school.slug}</a></p>}
      </Card>
      <Card>
        <CardHeader title="Document numbering" description="Prefixes for new numbers, e.g. ADM-2026-00042." />
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Admission"><Input {...s.bind('admission_prefix')} /></Field>
          <Field label="Invoice"><Input {...s.bind('invoice_prefix')} /></Field>
          <Field label="Receipt"><Input {...s.bind('receipt_prefix')} /></Field>
        </div>
      </Card>
      <Card>
        <CardHeader title="Library" />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Loan period (days)"><Input type="number" min={1} {...s.bind('library_loan_days')} /></Field>
          <Field label="Overdue fine per day"><Input type="number" min={0} {...s.bind('library_daily_fine')} /></Field>
        </div>
      </Card>
      {s.error && <Notice tone="error" className="xl:col-span-2">{s.error}</Notice>}
      <div className="flex justify-end xl:col-span-2"><Button type="submit" loading={s.saving} icon={<Save className="h-4 w-4" />}>Save preferences</Button></div>
    </form>
  );
}

function AuditLog() {
  const [search, setSearch] = useState('');
  const [entity, setEntity] = useState('');
  const debounced = useDebounced(search);
  const { data, loading } = useApi<any>(`/audit-logs${qs({ search: debounced, entity, limit: 200 })}`);
  return (
    <div>
      <div className="mb-4 flex flex-wrap gap-3">
        <SearchInput value={search} onChange={setSearch} placeholder="Search by person or action" className="max-w-sm flex-1" />
        <Select value={entity} onChange={(e) => setEntity(e.target.value)} className="w-48" aria-label="Area">
          <option value="">All areas</option>
          {['auth', 'students', 'staff', 'admissions', 'attendance', 'assessments', 'finance', 'settings', 'users', 'messages', 'library'].map((e) => <option key={e} value={e}>{titleCase(e)}</option>)}
        </Select>
      </div>
      <Card padded={false}>
        {loading && !data ? <Loading /> : !data.logs.length ? <EmptyState icon={<ShieldCheck className="h-5 w-5" />} title="No activity found" /> : (
          <Table>
            <thead><tr><Th>When</Th><Th>Who</Th><Th>Action</Th><Th>Area</Th><Th>Details</Th></tr></thead>
            <tbody>
              {data.logs.map((l: any) => (
                <Tr key={l.id}>
                  <Td className="whitespace-nowrap text-muted">{formatDateTime(l.created_at)}</Td>
                  <Td className="max-w-[220px] truncate">{l.actor}</Td>
                  <Td className="font-medium">{titleCase(l.action.toLowerCase())}</Td>
                  <Td><Badge>{l.entity}</Badge></Td>
                  <Td className="max-w-sm truncate text-xs text-muted" >{l.details && typeof l.details === 'object' ? Object.entries(l.details).filter(([k]) => k !== 'ip').map(([k, v]) => `${k}: ${typeof v === 'object' ? JSON.stringify(v) : v}`).join(' · ') : String(l.details || '')}</Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </div>
  );
}

/* ================================================================== */
/* My account                                                           */
/* ================================================================== */

export function Account() {
  const { user, refresh } = useAuth();
  const toast = useToast();
  const [profile, setProfile] = useState({ first_name: user?.first_name || '', last_name: user?.last_name || '', phone: user?.phone || '' });
  const [pw, setPw] = useState({ current: '', next: '', confirm: '' });
  const [saving, setSaving] = useState<'' | 'profile' | 'password'>('');
  const [error, setError] = useState('');
  const saveProfile = async (e: FormEvent) => {
    e.preventDefault();
    setSaving('profile');
    try {
      await api.patch('/auth/me', profile);
      await refresh();
      toast('Profile updated');
    } catch (err: any) {
      toast(err.message, 'error');
    } finally {
      setSaving('');
    }
  };
  const savePassword = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    if (pw.next !== pw.confirm) return setError('The new passwords do not match.');
    setSaving('password');
    try {
      await api.post('/auth/change-password', { current_password: pw.current, new_password: pw.next });
      setPw({ current: '', next: '', confirm: '' });
      toast('Password changed');
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving('');
    }
  };
  return (
    <div>
      <PageHeader title="My account" description={`${user?.email} · ${user ? ROLE_LABELS[user.role] : ''}`} />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="Profile" />
          <form onSubmit={saveProfile} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="First name"><Input value={profile.first_name} onChange={(e) => setProfile({ ...profile, first_name: e.target.value })} /></Field>
              <Field label="Last name"><Input value={profile.last_name} onChange={(e) => setProfile({ ...profile, last_name: e.target.value })} /></Field>
            </div>
            <Field label="Phone" hint="Used to pre-fill M-Pesa payments."><Input type="tel" value={profile.phone || ''} onChange={(e) => setProfile({ ...profile, phone: e.target.value })} /></Field>
            <Button type="submit" loading={saving === 'profile'}>Save profile</Button>
          </form>
        </Card>
        <Card>
          <CardHeader title="Change password" />
          <form onSubmit={savePassword} className="space-y-4">
            <Field label="Current password"><Input type="password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} required autoComplete="current-password" /></Field>
            <Field label="New password" hint="At least 10 characters, with letters and numbers."><Input type="password" value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} required minLength={10} autoComplete="new-password" /></Field>
            <Field label="Confirm new password"><Input type="password" value={pw.confirm} onChange={(e) => setPw({ ...pw, confirm: e.target.value })} required autoComplete="new-password" /></Field>
            {error && <Notice tone="error">{error}</Notice>}
            <Button type="submit" loading={saving === 'password'}>Update password</Button>
          </form>
        </Card>
      </div>
    </div>
  );
}
