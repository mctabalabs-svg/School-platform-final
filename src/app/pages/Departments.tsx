import { FormEvent, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { BarChart3, BookOpen, Crown, Network, Pencil, Plus, ShieldCheck, Trash2, UserCog, Users } from 'lucide-react';
import { can, hasCap, useAuth } from '../../lib/auth';
import { api } from '../../lib/api';
import { useApi } from '../../lib/useApi';
import { Avatar, Badge, Button, Card, CardHeader, EmptyState, ErrorState, Field, Input, Loading, Modal, Notice, PageHeader, Progress, Select, Table, Tabs, Td, Textarea, Th, Tr, cx, useConfirm, useToast } from '../../ui';

const GROUPS: Array<{ id: string; title: string; description: string; icon: any }> = [
  { id: 'leadership', title: 'School leadership', description: 'The principal and deputies.', icon: Crown },
  { id: 'academic', title: 'Academic leadership', description: 'Curriculum, timetable and examinations.', icon: BookOpen },
  { id: 'pastoral', title: 'Discipline & welfare', description: 'Discipline, guidance, health and boarding.', icon: ShieldCheck },
  { id: 'operations', title: 'Operations & co-curricular', description: 'Games, events, admissions and the front office.', icon: UserCog },
];

const CAP_LABELS: Record<string, string> = {
  academics: 'All classes’ timetable, assessments & report cards',
  discipline: 'Discipline register',
  welfare: 'Clinic & health notes',
  boarding: 'Dormitories & boarders',
  admissions: 'Admissions & enrolment',
  events: 'School calendar',
  communications: 'Announcements',
};

export default function Departments() {
  const [params] = useSearchParams();
  const [tab, setTab] = useState<'roles' | 'departments'>(params.get('tab') === 'departments' ? 'departments' : 'roles');
  return (
    <div>
      <PageHeader
        title="Departments & roles"
        description="How the school is organised: who leads, who heads each department, and the responsibilities staff hold. Each responsibility comes with the access it needs."
      />
      <Tabs tabs={[{ id: 'roles', label: 'Leadership & responsibilities' }, { id: 'departments', label: 'Departments' }]} value={tab} onChange={setTab} />
      {tab === 'roles' ? <Responsibilities /> : <DepartmentList />}
    </div>
  );
}

/* ------------------------------------------------------------------ */

function Responsibilities() {
  const { user } = useAuth();
  const canAppoint = can(user, 'owners');
  const { data, loading, error, reload } = useApi<any>('/positions');
  const [editing, setEditing] = useState<any>(null);
  if (loading && !data) return <Loading />;
  if (error) return <ErrorState message={error} onRetry={reload} />;

  return (
    <div className="space-y-6">
      {GROUPS.map((group) => {
        const positions = data.positions.filter((p: any) => p.group === group.id);
        return (
          <Card key={group.id}>
            <CardHeader title={<span className="flex items-center gap-2"><group.icon className="h-4 w-4 text-brand-600" /> {group.title}</span>} description={group.description} />
            <div className="grid gap-3 md:grid-cols-2">
              {positions.map((p: any) => (
                <div key={p.id} className={cx('rounded-xl border p-4', p.holders.length ? 'border-line' : 'border-dashed border-slate-300 bg-paper')}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-semibold text-ink">{p.label}</p>
                      <p className="text-xs text-muted">{p.description}</p>
                    </div>
                    {canAppoint && (
                      <Button size="sm" variant="ghost" icon={<Pencil className="h-3.5 w-3.5" />} onClick={() => setEditing(p)} aria-label={`Appoint ${p.label}`}>
                        {p.holders.length ? 'Change' : 'Appoint'}
                      </Button>
                    )}
                  </div>
                  <div className="mt-3 space-y-2">
                    {p.holders.length ? (
                      p.holders.map((h: any) => (
                        <Link key={h.staff_id} to={`/app/staff/${h.staff_id}`} className="flex items-center gap-2.5 rounded-lg hover:bg-paper">
                          <Avatar name={h.name} size={30} />
                          <span className="min-w-0">
                            <span className="block truncate text-sm font-medium text-ink">{h.name}</span>
                            <span className="block truncate text-xs text-muted">{[h.job_title, h.phone].filter(Boolean).join(' · ')}</span>
                          </span>
                          {!h.has_login && <Badge className="ml-auto">No login</Badge>}
                        </Link>
                      ))
                    ) : (
                      <p className="text-sm text-muted">Not assigned</p>
                    )}
                  </div>
                  {p.capabilities.length > 0 && (
                    <div className="mt-3 flex flex-wrap gap-1 border-t border-line pt-3">
                      {p.capabilities.map((c: string) => (
                        <span key={c} className="rounded-full bg-brand-50 px-2 py-0.5 text-[10px] font-medium text-brand-700">{CAP_LABELS[c]}</span>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </Card>
        );
      })}

      <Card>
        <CardHeader title="Class teachers" description="Set from each class’s page. Class teachers take registers and write report-card comments for their class." />
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {data.class_teachers.map((c: any) => (
            <Link key={c.class_id} to={`/app/classes/${c.class_id}`} className="flex items-center justify-between rounded-lg border border-line px-3 py-2 text-sm hover:border-brand-300">
              <span className="font-medium text-ink">{c.class_name}</span>
              <span className={c.name ? 'text-muted' : 'text-gold-600'}>{c.name || 'Not assigned'}</span>
            </Link>
          ))}
        </div>
      </Card>

      {!canAppoint && <Notice tone="info">Only the school administrator or principal can appoint people to these responsibilities.</Notice>}
      {editing && <AppointModal position={editing} onClose={() => setEditing(null)} onDone={reload} />}
    </div>
  );
}

function AppointModal({ position, onClose, onDone }: { position: any; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const staff = useApi<any>('/staff');
  const [selected, setSelected] = useState<string[]>(position.holders.map((h: any) => h.staff_id));
  const [search, setSearch] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const list = (staff.data?.staff || []).filter((s: any) => !search || `${s.first_name} ${s.last_name} ${s.job_title || ''}`.toLowerCase().includes(search.toLowerCase()));
  const toggle = (id: string) =>
    setSelected((cur) => (position.single ? (cur[0] === id ? [] : [id]) : cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));
  const save = async () => {
    setSaving(true);
    setError('');
    try {
      await api.put(`/positions/${position.id}`, { staff_ids: selected });
      toast(`${position.label} updated`);
      onDone();
      onClose();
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
      title={position.label}
      description={position.single ? 'Choose one person.' : 'Choose one or more people.'}
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button onClick={save} loading={saving}>Save</Button></>}
    >
      <div className="space-y-3">
        {position.capabilities.length > 0 && (
          <Notice tone="info">
            They’ll be able to manage: {position.capabilities.map((c: string) => CAP_LABELS[c]).join(', ')}. Staff need a login to use these powers.
          </Notice>
        )}
        <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search staff" aria-label="Search staff" />
        <ul className="max-h-[45vh] divide-y divide-line overflow-y-auto rounded-xl border border-line">
          {list.map((s: any) => {
            const on = selected.includes(s.id);
            return (
              <li key={s.id}>
                <button type="button" onClick={() => toggle(s.id)} className={cx('flex w-full items-center gap-3 px-3 py-2 text-left', on ? 'bg-brand-50' : 'hover:bg-paper')}>
                  <input type={position.single ? 'radio' : 'checkbox'} readOnly checked={on} className="h-4 w-4 accent-brand-600" tabIndex={-1} />
                  <Avatar name={`${s.first_name} ${s.last_name}`} size={28} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{s.first_name} {s.last_name}</span>
                    <span className="block truncate text-xs text-muted">{[s.job_title, s.department].filter(Boolean).join(' · ') || (s.staff_type === 'teaching' ? 'Teacher' : 'Staff')}</span>
                  </span>
                  {!s.login_role && <Badge>No login</Badge>}
                </button>
              </li>
            );
          })}
        </ul>
        {error && <Notice tone="error">{error}</Notice>}
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */

function DepartmentList() {
  const { user } = useAuth();
  const toast = useToast();
  const confirm = useConfirm();
  const canManage = can(user, 'leadership') || hasCap(user, 'academics');
  const { data, loading, error, reload } = useApi<any>('/departments');
  const [editing, setEditing] = useState<any>(null);
  const [viewing, setViewing] = useState<any>(null);
  if (loading && !data) return <Loading />;
  if (error) return <ErrorState message={error} onRetry={reload} />;
  const canView = (d: any) => can(user, 'leadership') || hasCap(user, 'academics') || user?.role === 'board' || user?.departments_led?.includes(d.name);

  return (
    <div>
      {canManage && (
        <div className="mb-4 flex justify-end">
          <Button icon={<Plus className="h-4 w-4" />} onClick={() => setEditing({})}>New department</Button>
        </div>
      )}
      {!data.departments.length ? (
        <Card><EmptyState icon={<Network className="h-5 w-5" />} title="No departments yet" description="Group subjects and teachers into departments, each led by a Head of Department." /></Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {data.departments.map((d: any) => (
            <Card key={d.id} className="flex flex-col">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="font-semibold text-ink">{d.name}</h3>
                  {d.description && <p className="mt-0.5 text-xs text-muted">{d.description}</p>}
                </div>
                {canManage && (
                  <div className="flex">
                    <Button size="sm" variant="ghost" aria-label="Edit department" icon={<Pencil className="h-3.5 w-3.5" />} onClick={() => setEditing(d)} />
                    <Button size="sm" variant="ghost" aria-label="Delete department" icon={<Trash2 className="h-3.5 w-3.5" />} onClick={async () => {
                      if ((await confirm({ title: `Delete ${d.name}?`, danger: true, confirmLabel: 'Delete' })) === false) return;
                      try { await api.del(`/departments/${d.id}`); toast('Department deleted'); void reload(); } catch (e: any) { toast(e.message, 'error'); }
                    }} />
                  </div>
                )}
              </div>
              <div className="mt-4 flex items-center gap-2.5 rounded-xl bg-paper p-3">
                <Avatar name={d.head_name || '?'} size={34} />
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-muted">Head of department</p>
                  <p className="truncate text-sm font-medium text-ink">{d.head_name || <span className="text-gold-600">Not assigned</span>}</p>
                </div>
              </div>
              <div className="mt-4 space-y-3 text-sm">
                <div>
                  <p className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-muted"><BookOpen className="h-3.5 w-3.5" /> Subjects ({d.subjects.length})</p>
                  <div className="flex flex-wrap gap-1">
                    {d.subjects.length ? d.subjects.map((s: any) => <Badge key={s.id}>{s.name}</Badge>) : <span className="text-xs text-muted">None</span>}
                  </div>
                </div>
                <div>
                  <p className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-muted"><Users className="h-3.5 w-3.5" /> Teachers ({d.members.length})</p>
                  <p className="text-xs text-ink">{d.members.length ? d.members.map((m: any) => m.name).join(', ') : <span className="text-muted">None</span>}</p>
                </div>
              </div>
              {canView(d) && (
                <Button size="sm" variant="secondary" className="mt-auto self-start" icon={<BarChart3 className="h-3.5 w-3.5" />} onClick={() => setViewing(d)}>
                  Department overview
                </Button>
              )}
            </Card>
          ))}
        </div>
      )}
      <p className="mt-6 text-xs text-muted">Teachers join a department through the “Department” field on their staff record; subjects through the subject’s department.</p>
      {editing && <DepartmentModal department={editing} onClose={() => setEditing(null)} onDone={reload} />}
      {viewing && <DepartmentOverview department={viewing} onClose={() => setViewing(null)} />}
    </div>
  );
}

function DepartmentModal({ department, onClose, onDone }: { department: any; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const staff = useApi<any>('/staff?staff_type=teaching');
  const [form, setForm] = useState({ name: department.name || '', head_staff_id: department.head_staff_id || '', description: department.description || '' });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const payload = { ...form, head_staff_id: form.head_staff_id || null };
      if (department.id) await api.patch(`/departments/${department.id}`, payload);
      else await api.post('/departments', payload);
      toast('Department saved');
      onDone();
      onClose();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };
  return (
    <Modal open onClose={onClose} title={department.id ? `Edit ${department.name}` : 'New department'} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" form="dept-form" loading={saving}>Save</Button></>}>
      <form id="dept-form" onSubmit={submit} className="space-y-4">
        <Field label="Department name" required hint={department.id ? 'Renaming updates the department on its subjects and staff.' : undefined}>
          <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required placeholder="e.g. Sciences" />
        </Field>
        <Field label="Head of department" hint="Can see and mark every assessment in this department’s subjects across all classes.">
          <Select value={form.head_staff_id} onChange={(e) => setForm({ ...form, head_staff_id: e.target.value })}>
            <option value="">Not assigned</option>
            {staff.data?.staff.map((s: any) => <option key={s.id} value={s.id}>{s.first_name} {s.last_name}{s.department ? ` (${s.department})` : ''}</option>)}
          </Select>
        </Field>
        <Field label="Description"><Textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></Field>
        {error && <Notice tone="error">{error}</Notice>}
      </form>
    </Modal>
  );
}

function DepartmentOverview({ department, onClose }: { department: any; onClose: () => void }) {
  const { data, loading, error } = useApi<any>(`/departments/${department.id}/overview`);
  const bySubject = useMemo(() => {
    const map = new Map<string, any[]>();
    for (const row of data?.performance || []) map.set(row.subject, [...(map.get(row.subject) || []), row]);
    return [...map.entries()];
  }, [data]);
  return (
    <Modal open onClose={onClose} size="xl" title={`${department.name} department`} description={data ? `Head: ${data.department.head_name || 'not assigned'} · ${data.term?.name || 'No current term'}` : undefined}>
      {loading && !data ? <Loading /> : error ? <Notice tone="error">{error}</Notice> : (
        <div className="space-y-6">
          {!bySubject.length ? <EmptyState title="No subjects are taught in this department yet" description="Assign teachers to this department’s subjects from each class page." /> : (
            <Table>
              <thead><tr><Th>Subject</Th><Th>Class</Th><Th>Teacher</Th><Th align="right">Assessments</Th><Th>Marking</Th><Th align="right">Average</Th></tr></thead>
              <tbody>
                {bySubject.flatMap(([subject, rows]) =>
                  rows.map((r: any, i: number) => {
                    const coverage = Number(r.learners) ? (Number(r.learners_marked) / Number(r.learners)) * 100 : 0;
                    const avg = r.average === null ? null : Number(r.average);
                    return (
                      <Tr key={`${subject}-${r.class_id}`}>
                        <Td className="font-medium">{i === 0 ? subject : ''}</Td>
                        <Td>{r.class_name}</Td>
                        <Td className="text-muted">{r.teacher || '—'}</Td>
                        <Td align="right">{r.assessments}</Td>
                        <Td className="w-40"><div className="flex items-center gap-2"><Progress value={coverage} tone={coverage >= 90 ? 'brand' : 'gold'} /><span className="w-9 text-right text-xs tabular-nums text-muted">{Math.round(coverage)}%</span></div></Td>
                        <Td align="right">{avg === null ? '—' : <Badge tone={avg >= 70 ? 'green' : avg >= 50 ? 'gold' : 'red'}>{avg}%</Badge>}</Td>
                      </Tr>
                    );
                  })
                )}
              </tbody>
            </Table>
          )}
          <div>
            <h3 className="mb-2 text-sm font-semibold">Teachers in the department</h3>
            <div className="grid gap-2 sm:grid-cols-2">
              {data.staff.map((s: any) => (
                <Link key={s.id} to={`/app/staff/${s.id}`} className="flex items-center gap-2.5 rounded-lg border border-line px-3 py-2 hover:border-brand-300">
                  <Avatar name={s.name} size={28} />
                  <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{s.name}</span><span className="block truncate text-xs text-muted">{s.job_title || 'Teacher'} · {s.lessons_assigned} class-subjects</span></span>
                </Link>
              ))}
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
}
