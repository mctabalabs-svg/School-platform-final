import { FormEvent, useMemo, useState } from 'react';
import { Building2, GraduationCap, Inbox, LogOut, Plus, School, Sparkles, Users } from 'lucide-react';
import { useAuth } from '../lib/auth';
import { api } from '../lib/api';
import { useApi } from '../lib/useApi';
import { BRAND } from '../lib/brand';
import { formatDate, formatNumber, timeAgo, titleCase } from '../lib/format';
import { Badge, Button, Card, EmptyState, ErrorState, Field, Input, Loading, Modal, Notice, SearchInput, Select, Stat, Table, Tabs, Td, Textarea, Th, Tr, statusTone, useConfirm, useToast } from '../ui';
import { Logo } from '../marketing/MarketingLayout';

export default function PlatformConsole() {
  const { user, signOut } = useAuth();
  const [tab, setTab] = useState<'schools' | 'leads'>('schools');
  const overview = useApi<any>('/platform/overview');
  const o = overview.data;
  return (
    <div className="min-h-screen bg-paper">
      <header className="border-b border-line bg-white">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-3"><Logo /><Badge tone="gold">Platform console</Badge></div>
          <div className="flex items-center gap-3">
            <span className="hidden text-sm text-muted sm:block">{user?.name}</span>
            <Button variant="secondary" size="sm" icon={<LogOut className="h-3.5 w-3.5" />} onClick={signOut}>Sign out</Button>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        <h1 className="font-display text-3xl font-semibold text-ink">{BRAND.name} operations</h1>
        <p className="mt-1 text-sm text-muted">Every school on the platform, its usage and its subscription.</p>
        {o && (
          <div className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Stat label="Schools" value={formatNumber(o.schools)} icon={<Building2 className="h-4 w-4" />} hint={`${o.active_schools} active · ${o.new_schools_30d} new in 30 days`} />
            <Stat label="Learners" value={formatNumber(o.students)} icon={<GraduationCap className="h-4 w-4" />} tone="sky" hint="Active across all schools" />
            <Stat label="Staff" value={formatNumber(o.staff)} icon={<Users className="h-4 w-4" />} tone="gold" />
            <Stat label="Open leads" value={formatNumber(o.open_leads)} icon={<Inbox className="h-4 w-4" />} tone="rose" hint={Object.entries(o.by_plan).map(([p, n]) => `${n} ${p}`).join(' · ')} />
          </div>
        )}
        <div className="mt-8">
          <Tabs tabs={[{ id: 'schools', label: 'Schools', count: o?.schools }, { id: 'leads', label: 'Leads', count: o?.open_leads }]} value={tab} onChange={setTab} />
          {tab === 'schools' ? <Schools onChange={overview.reload} /> : <Leads onChange={overview.reload} />}
        </div>
      </main>
    </div>
  );
}

function Schools({ onChange }: { onChange: () => void }) {
  const toast = useToast();
  const confirm = useConfirm();
  const { data, loading, error, reload } = useApi<any>('/platform/schools');
  const [search, setSearch] = useState('');
  const [creating, setCreating] = useState(false);
  const [reviewing, setReviewing] = useState<string | null>(null);
  const pendingReview = (data?.schools || []).filter((s: any) => s.verification_status === 'pending').length;
  const rows = useMemo(() => (data?.schools || []).filter((s: any) => !search || `${s.name} ${s.admin_email} ${s.county}`.toLowerCase().includes(search.toLowerCase())), [data, search]);
  const update = async (s: any, values: Record<string, string>, message: string) => {
    try {
      await api.patch(`/platform/schools/${s.id}`, values);
      toast(message);
      void reload();
      onChange();
    } catch (e: any) {
      toast(e.message, 'error');
    }
  };
  return (
    <div>
      <div className="mb-4 flex flex-wrap gap-3">
        <SearchInput value={search} onChange={setSearch} placeholder="Search schools" className="max-w-sm flex-1" />
        {pendingReview > 0 && <Badge tone="gold" className="self-center">{pendingReview} awaiting verification</Badge>}
        <Button className="ml-auto" icon={<Plus className="h-4 w-4" />} onClick={() => setCreating(true)}>Provision a school</Button>
      </div>
      <Card padded={false}>
        {loading && !data ? <Loading /> : error ? <div className="p-5"><ErrorState message={error} onRetry={reload} /></div> : !rows.length ? <EmptyState icon={<School className="h-5 w-5" />} title="No schools yet" /> : (
          <Table>
            <thead><tr><Th>School</Th><Th>Verification</Th><Th>Contact</Th><Th align="right">Learners</Th><Th align="right">Staff</Th><Th>Last active</Th><Th>Plan</Th><Th>Status</Th><Th /></tr></thead>
            <tbody>
              {rows.map((s: any) => {
                const trialLeft = s.plan === 'trial' && s.trial_ends_at ? Math.ceil((new Date(s.trial_ends_at).getTime() - Date.now()) / 86_400_000) : null;
                return (
                  <Tr key={s.id}>
                    <Td><button type="button" onClick={() => setReviewing(s.id)} className="block text-left font-medium text-ink hover:text-brand-700">{s.name}</button><span className="text-xs text-muted">{[s.county, s.curriculum, titleCase(s.school_type)].filter(Boolean).join(' · ')} · joined {formatDate(s.created_at)}</span></Td>
                    <Td>
                      <Badge tone={s.verification_status === 'verified' ? 'green' : s.verification_status === 'rejected' ? 'red' : 'gold'}>{titleCase(s.verification_status)}</Badge>
                      {s.verification_status !== 'verified' && <button type="button" onClick={() => setReviewing(s.id)} className="mt-1 block text-xs font-semibold text-brand-700">Review →</button>}
                    </Td>
                    <Td><span className="block">{s.contact_name || '—'}</span><span className="text-xs text-muted">{s.admin_email}{s.phone ? ` · ${s.phone}` : ''}</span></Td>
                    <Td align="right">{formatNumber(s.students)}{s.student_estimate ? <span className="block text-xs text-muted">of ~{s.student_estimate}</span> : null}</Td>
                    <Td align="right">{formatNumber(s.staff)}</Td>
                    <Td className="text-muted">{s.last_active ? timeAgo(s.last_active) : 'Never'}</Td>
                    <Td>
                      <Select value={s.plan} onChange={(e) => update(s, { plan: e.target.value }, 'Plan updated')} className="h-9 w-32 text-xs" aria-label="Plan">
                        {['trial', 'starter', 'growth', 'enterprise'].map((p) => <option key={p} value={p}>{titleCase(p)}</option>)}
                      </Select>
                      {trialLeft !== null && <span className={`mt-1 block text-[11px] ${trialLeft < 7 ? 'text-rose-700' : 'text-muted'}`}><Sparkles className="mr-0.5 inline h-3 w-3" />{trialLeft > 0 ? `${trialLeft} days left` : 'Trial ended'}</span>}
                    </Td>
                    <Td><Badge tone={statusTone(s.status)}>{titleCase(s.status)}</Badge></Td>
                    <Td align="right">
                      {s.source !== 'demo' && (
                        <Button size="sm" variant="ghost" className={s.status === 'active' ? 'text-rose-700' : ''} onClick={async () => {
                          if (s.status === 'active' && (await confirm({ title: `Suspend ${s.name}?`, message: 'Everyone at this school is locked out until you reactivate it. No data is deleted.', danger: true, confirmLabel: 'Suspend school' })) === false) return;
                          void update(s, { status: s.status === 'active' ? 'suspended' : 'active' }, s.status === 'active' ? 'School suspended' : 'School reactivated');
                        }}>{s.status === 'active' ? 'Suspend' : 'Reactivate'}</Button>
                      )}
                    </Td>
                  </Tr>
                );
              })}
            </tbody>
          </Table>
        )}
      </Card>
      {reviewing && <ReviewSchoolModal id={reviewing} onClose={() => setReviewing(null)} onDone={() => { void reload(); onChange(); }} />}
      {creating && <ProvisionModal onClose={() => setCreating(false)} onDone={() => { void reload(); onChange(); }} />}
    </div>
  );
}

function ProvisionModal({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [form, setForm] = useState({ name: '', adminFirstName: '', adminLastName: '', adminEmail: '', adminPassword: '', phone: '', curriculum: 'CBC' });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const set = (k: string) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      await api.post('/platform/schools', form);
      toast(`${form.name} provisioned`);
      onDone();
      onClose();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };
  return (
    <Modal open onClose={onClose} title="Provision a school" description="Creates an isolated workspace with default terms, subjects and bell schedule, plus the first administrator." footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" form="prov-form" loading={saving}>Create school</Button></>}>
      <form id="prov-form" onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
        <Field label="School name" required className="sm:col-span-2"><Input value={form.name} onChange={set('name')} required /></Field>
        <Field label="Admin first name" required><Input value={form.adminFirstName} onChange={set('adminFirstName')} required /></Field>
        <Field label="Admin last name" required><Input value={form.adminLastName} onChange={set('adminLastName')} required /></Field>
        <Field label="Admin email" required><Input type="email" value={form.adminEmail} onChange={set('adminEmail')} required /></Field>
        <Field label="Phone"><Input type="tel" value={form.phone} onChange={set('phone')} /></Field>
        <Field label="Initial password" required hint="10+ characters with letters and numbers. Share it securely." className="sm:col-span-2"><Input type="text" value={form.adminPassword} onChange={set('adminPassword')} required minLength={10} /></Field>
        {error && <Notice tone="error" className="sm:col-span-2">{error}</Notice>}
      </form>
    </Modal>
  );
}

function Leads({ onChange }: { onChange: () => void }) {
  const toast = useToast();
  const { data, loading, reload } = useApi<any>('/platform/leads');
  return (
    <Card padded={false}>
      {loading && !data ? <Loading /> : !data.leads.length ? <EmptyState icon={<Inbox className="h-5 w-5" />} title="No leads yet" description="Walkthrough requests from the website appear here." /> : (
        <Table>
          <thead><tr><Th>Contact</Th><Th>School</Th><Th>Message</Th><Th>Received</Th><Th>Status</Th></tr></thead>
          <tbody>
            {data.leads.map((l: any) => (
              <Tr key={l.id}>
                <Td><span className="block font-medium">{l.name}</span><a href={`mailto:${l.email}`} className="text-xs text-brand-700">{l.email}</a>{l.phone && <span className="block text-xs text-muted">{l.phone}</span>}</Td>
                <Td><span className="block">{l.school_name || '—'}</span><span className="text-xs text-muted">{[l.role, l.student_estimate && `${l.student_estimate} learners`].filter(Boolean).join(' · ')}</span></Td>
                <Td className="max-w-sm text-xs text-muted">{l.message || '—'}</Td>
                <Td className="whitespace-nowrap text-muted">{timeAgo(l.created_at)}</Td>
                <Td>
                  <Select value={l.status} onChange={async (e) => { await api.patch(`/platform/leads/${l.id}`, { status: e.target.value }); toast('Lead updated'); void reload(); onChange(); }} className="h-9 w-32 text-xs" aria-label="Lead status">
                    {['new', 'contacted', 'won', 'lost'].map((s) => <option key={s} value={s}>{titleCase(s)}</option>)}
                  </Select>
                </Td>
              </Tr>
            ))}
          </tbody>
        </Table>
      )}
    </Card>
  );
}

const OWNERSHIP: Record<string, string> = { public: 'Public', private: 'Private', faith_based: 'Faith-based', community: 'Community', international: 'International' };

function ReviewSchoolModal({ id, onClose, onDone }: { id: string; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const { data, loading } = useApi<any>(`/platform/schools/${id}`);
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState('');
  const [error, setError] = useState('');
  const decide = async (status: 'verified' | 'rejected' | 'pending') => {
    setSaving(status);
    setError('');
    try {
      await api.patch(`/platform/schools/${id}`, { verification_status: status, verification_notes: notes || null });
      toast(status === 'verified' ? 'School verified — the administrators have been notified' : status === 'rejected' ? 'School asked to correct its details' : 'Marked as pending');
      onDone();
      onClose();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving('');
    }
  };
  const s = data?.school;
  return (
    <Modal open onClose={onClose} size="lg" title={s ? s.name : 'School'} description={s ? `Registered ${formatDate(s.created_at)} · ${s.source === 'self_service' ? 'self-service sign-up' : s.source}` : undefined}
      footer={s && (
        <>
          <Button variant="ghost" className="mr-auto text-rose-700" onClick={() => decide('rejected')} loading={saving === 'rejected'}>Ask for corrections</Button>
          {s.verification_status !== 'pending' && <Button variant="secondary" onClick={() => decide('pending')} loading={saving === 'pending'}>Mark pending</Button>}
          <Button onClick={() => decide('verified')} loading={saving === 'verified'} disabled={s.verification_status === 'verified'}>Verify school</Button>
        </>
      )}>
      {loading || !s ? <Loading /> : (
        <div className="space-y-5 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={s.verification_status === 'verified' ? 'green' : s.verification_status === 'rejected' ? 'red' : 'gold'}>{titleCase(s.verification_status)}</Badge>
            {s.verified_at && <span className="text-xs text-muted">Verified {formatDate(s.verified_at)} by {s.verified_by}</span>}
          </div>
          <section>
            <h3 className="mb-2 font-semibold text-ink">Official identity</h3>
            <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
              {[
                ['Registration no.', s.registration_number || (s.registration_pending ? 'Registration in progress' : 'Not provided')],
                ['KNEC centre code', s.knec_code],
                ['Ownership', OWNERSHIP[s.ownership]],
                ['Type / curriculum', [titleCase(s.school_type), s.curriculum].filter(Boolean).join(' · ')],
                ['Head teacher', s.head_teacher_name],
                ['Learners (stated)', s.student_estimate],
              ].map(([k, v]) => (
                <div key={k as string}><dt className="text-xs text-muted">{k}</dt><dd className="font-medium text-ink">{v || '—'}</dd></div>
              ))}
            </dl>
          </section>
          <section>
            <h3 className="mb-2 font-semibold text-ink">Location & contacts</h3>
            <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
              {[
                ['County / sub-county', [s.county, s.sub_county].filter(Boolean).join(' · ')],
                ['Physical address', s.physical_address],
                ['School phone', s.official_phone],
                ['School email', s.official_email],
                ['Website', s.website],
                ['Registered by', `${s.contact_name || '—'} (${titleCase(s.registrant_role) || 'role not given'}) · ${s.admin_email}`],
              ].map(([k, v]) => (
                <div key={k as string}><dt className="text-xs text-muted">{k}</dt><dd className="font-medium text-ink break-words">{v || '—'}</dd></div>
              ))}
            </dl>
          </section>
          <section>
            <h3 className="mb-2 font-semibold text-ink">Leadership on the platform</h3>
            <ul className="divide-y divide-line rounded-xl border border-line">
              {data.leadership.map((p: any, i: number) => (
                <li key={i} className="flex items-center justify-between gap-3 px-3 py-2">
                  <span className="min-w-0"><span className="block truncate font-medium">{p.first_name} {p.last_name}</span><span className="block truncate text-xs text-muted">{[p.email, p.phone].filter(Boolean).join(' · ')}</span></span>
                  <Badge>{titleCase(p.role)}{p.status !== 'active' ? ` · ${p.status}` : ''}</Badge>
                </li>
              ))}
            </ul>
            <p className="mt-2 text-xs text-muted">{data.counts.students ?? 0} learners · {data.counts.staff ?? 0} staff · {data.counts.classes ?? 0} classes · last active {data.counts.last_active ? timeAgo(data.counts.last_active) : 'never'}</p>
          </section>
          <Notice tone="info">Check the registration number against the Ministry of Education / KNEC records and call the school phone before verifying.</Notice>
          <Field label="Note to the school" hint="Required when asking for corrections. Shown to the school’s administrators.">
            <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder={s.verification_notes || 'e.g. The registration number doesn’t match Ministry records — please check and update it.'} />
          </Field>
          {error && <Notice tone="error">{error}</Notice>}
        </div>
      )}
    </Modal>
  );
}
