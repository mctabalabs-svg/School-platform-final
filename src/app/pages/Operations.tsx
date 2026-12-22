import { FormEvent, ReactNode, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { BedDouble, BookOpen, Bus, HeartPulse, Pencil, Plus, ShieldAlert, Trash2, Undo2 } from 'lucide-react';
import { can, useAuth, canDo } from '../../lib/auth';
import { api } from '../../lib/api';
import { useApi } from '../../lib/useApi';
import { formatDate, formatMoney, titleCase } from '../../lib/format';
import { Badge, Button, Card, Checkbox, EmptyState, Field, Input, Loading, Modal, Notice, PageHeader, Progress, SearchInput, Select, Table, Tabs, Td, Textarea, Th, Tr, useConfirm, useToast } from '../../ui';
import { StudentSelect } from './Finance';

/* ------------------------------------------------------------------ */
/* Generic record form used by the simple registers                     */
/* ------------------------------------------------------------------ */

type FieldDef = { key: string; label: string; type?: 'text' | 'number' | 'date' | 'textarea' | 'select' | 'checkbox' | 'student'; options?: Array<[string, string]>; required?: boolean; full?: boolean; hint?: string };

function RecordModal({ title, endpoint, fields, record, onClose, onDone }: { title: string; endpoint: string; fields: FieldDef[]; record?: any; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [form, setForm] = useState<Record<string, any>>(() =>
    Object.fromEntries(fields.map((f) => [f.key, record?.[f.key] !== undefined && record?.[f.key] !== null ? (f.type === 'date' ? String(record[f.key]).slice(0, 10) : record[f.key]) : f.type === 'checkbox' ? false : f.options?.[0]?.[0] ?? '']))
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const payload = Object.fromEntries(Object.entries(form).map(([k, v]) => [k, fields.find((f) => f.key === k)?.type === 'number' && v !== '' ? Number(v) : v]));
      if (record?.id) await api.patch(`${endpoint}/${record.id}`, payload);
      else await api.post(endpoint, payload);
      toast('Saved');
      onDone();
      onClose();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };
  return (
    <Modal open onClose={onClose} title={title} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" form="record-form" loading={saving}>Save</Button></>}>
      <form id="record-form" onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
        {fields.map((f) => {
          const span = f.full || f.type === 'textarea' || f.type === 'student' ? 'sm:col-span-2' : '';
          if (f.type === 'checkbox') return <div key={f.key} className={span}><Checkbox label={f.label} checked={Boolean(form[f.key])} onChange={(v) => setForm({ ...form, [f.key]: v })} /></div>;
          return (
            <Field key={f.key} label={f.label} required={f.required} className={span} hint={f.hint}>
              {f.type === 'textarea' ? (
                <Textarea value={form[f.key]} onChange={(e) => setForm({ ...form, [f.key]: e.target.value })} required={f.required} />
              ) : f.type === 'select' ? (
                <Select value={form[f.key]} onChange={(e) => setForm({ ...form, [f.key]: e.target.value })}>{f.options!.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select>
              ) : f.type === 'student' ? (
                record?.id ? <Input value={record.student_name || ''} disabled /> : <StudentSelect value={form[f.key]} onChange={(id) => setForm({ ...form, [f.key]: id })} />
              ) : (
                <Input type={f.type || 'text'} value={form[f.key]} onChange={(e) => setForm({ ...form, [f.key]: e.target.value })} required={f.required} />
              )}
            </Field>
          );
        })}
        {error && <Notice tone="error" className="sm:col-span-2">{error}</Notice>}
      </form>
    </Modal>
  );
}

function useRegister(endpoint: string) {
  const toast = useToast();
  const confirm = useConfirm();
  const state = useApi<any>(endpoint);
  const remove = async (id: string, label: string) => {
    if ((await confirm({ title: `Delete ${label}?`, danger: true, confirmLabel: 'Delete' })) === false) return;
    try {
      await api.del(`${endpoint.split('?')[0]}/${id}`);
      toast('Deleted');
      void state.reload();
    } catch (e: any) {
      toast(e.message, 'error');
    }
  };
  return { ...state, remove };
}

function RowActions({ onEdit, onDelete }: { onEdit?: () => void; onDelete?: () => void }) {
  return (
    <div className="flex justify-end gap-1">
      {onEdit && <Button size="sm" variant="ghost" aria-label="Edit" icon={<Pencil className="h-3.5 w-3.5" />} onClick={onEdit} />}
      {onDelete && <Button size="sm" variant="ghost" aria-label="Delete" icon={<Trash2 className="h-3.5 w-3.5" />} onClick={onDelete} />}
    </div>
  );
}

function Section({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <Card padded={false}>
      <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-4"><h3 className="text-sm font-semibold">{title}</h3>{action}</div>
      {children}
    </Card>
  );
}

/* ================================================================== */
/* Library                                                              */
/* ================================================================== */

const BOOK_FIELDS: FieldDef[] = [
  { key: 'title', label: 'Title', required: true, full: true },
  { key: 'author', label: 'Author' },
  { key: 'isbn', label: 'ISBN' },
  { key: 'category', label: 'Category', hint: 'e.g. Textbooks, Literature, Reference' },
  { key: 'publisher', label: 'Publisher' },
  { key: 'shelf', label: 'Shelf / location' },
  { key: 'copies_total', label: 'Number of copies', type: 'number', required: true },
];

export function Library() {
  const { settings } = useAuth();
  const toast = useToast();
  const [tab, setTab] = useState<'loans' | 'books'>('loans');
  const books = useRegister('/library/books?limit=500');
  const loans = useApi<any>('/library/loans');
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<any>(null);
  const [issuing, setIssuing] = useState(false);
  const filtered = useMemo(() => (books.data?.items || []).filter((b: any) => !search || `${b.title} ${b.author} ${b.isbn}`.toLowerCase().includes(search.toLowerCase())), [books.data, search]);
  const overdue = (loans.data?.loans || []).filter((l: any) => l.overdue_days > 0).length;

  const returnBook = async (loan: any) => {
    try {
      const res = await api.post(`/library/loans/${loan.id}/return`, {});
      toast(res.fine ? `Returned — fine of ${formatMoney(res.fine, settings.currency)}` : 'Book returned');
      void loans.reload();
      void books.reload();
    } catch (e: any) {
      toast(e.message, 'error');
    }
  };

  return (
    <div>
      <PageHeader title="Library" description={`${books.data?.items.length ?? '…'} titles · ${loans.data?.loans.length ?? '…'} books on loan${overdue ? ` · ${overdue} overdue` : ''}`} actions={<><Button variant="secondary" icon={<Plus className="h-4 w-4" />} onClick={() => setEditing({})}>Add book</Button><Button icon={<BookOpen className="h-4 w-4" />} onClick={() => setIssuing(true)}>Issue a book</Button></>} />
      <Tabs tabs={[{ id: 'loans', label: 'On loan', count: loans.data?.loans.length }, { id: 'books', label: 'Catalogue', count: books.data?.items.length }]} value={tab} onChange={setTab} />
      {tab === 'loans' ? (
        <Card padded={false}>
          {loans.loading && !loans.data ? <Loading /> : !loans.data.loans.length ? <EmptyState icon={<BookOpen className="h-5 w-5" />} title="No books on loan" /> : (
            <Table>
              <thead><tr><Th>Book</Th><Th>Borrower</Th><Th>Issued</Th><Th>Due</Th><Th align="right">Fine so far</Th><Th /></tr></thead>
              <tbody>
                {loans.data.loans.map((l: any) => (
                  <Tr key={l.id}>
                    <Td><span className="font-medium">{l.title}</span><span className="block text-xs text-muted">{l.author}</span></Td>
                    <Td>{l.borrower}<span className="block text-xs text-muted">{l.borrower_type === 'student' ? l.class_name : 'Staff'}</span></Td>
                    <Td className="text-muted">{formatDate(l.issued_on)}</Td>
                    <Td>{l.overdue_days > 0 ? <Badge tone="red">{l.overdue_days} days overdue</Badge> : formatDate(l.due_on)}</Td>
                    <Td align="right">{l.accrued_fine ? formatMoney(l.accrued_fine, settings.currency) : '—'}</Td>
                    <Td align="right"><Button size="sm" variant="secondary" icon={<Undo2 className="h-3.5 w-3.5" />} onClick={() => returnBook(l)}>Return</Button></Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
          )}
        </Card>
      ) : (
        <>
          <SearchInput value={search} onChange={setSearch} placeholder="Search title, author or ISBN" className="mb-4 max-w-md" />
          <Card padded={false}>
            {books.loading && !books.data ? <Loading /> : !filtered.length ? <EmptyState icon={<BookOpen className="h-5 w-5" />} title="No books found" /> : (
              <Table>
                <thead><tr><Th>Title</Th><Th>Category</Th><Th>Shelf</Th><Th align="right">Available</Th><Th /></tr></thead>
                <tbody>
                  {filtered.map((b: any) => (
                    <Tr key={b.id}>
                      <Td><span className="font-medium">{b.title}</span><span className="block text-xs text-muted">{b.author}{b.isbn ? ` · ${b.isbn}` : ''}</span></Td>
                      <Td>{b.category ? <Badge>{b.category}</Badge> : '—'}</Td>
                      <Td className="text-muted">{b.shelf || '—'}</Td>
                      <Td align="right"><span className={Number(b.available) === 0 ? 'font-semibold text-rose-700' : ''}>{b.available}</span> / {b.copies_total}</Td>
                      <Td><RowActions onEdit={() => setEditing(b)} onDelete={() => books.remove(b.id, b.title)} /></Td>
                    </Tr>
                  ))}
                </tbody>
              </Table>
            )}
          </Card>
        </>
      )}
      {editing && <RecordModal title={editing.id ? 'Edit book' : 'Add a book'} endpoint="/library/books" fields={BOOK_FIELDS} record={editing.id ? editing : undefined} onClose={() => setEditing(null)} onDone={books.reload} />}
      {issuing && <IssueModal books={books.data?.items || []} onClose={() => setIssuing(false)} onDone={() => { void loans.reload(); void books.reload(); }} />}
    </div>
  );
}

function IssueModal({ books, onClose, onDone }: { books: any[]; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const staff = useApi<any>('/staff');
  const [bookId, setBookId] = useState('');
  const [borrowerType, setBorrowerType] = useState<'student' | 'staff'>('student');
  const [studentId, setStudentId] = useState('');
  const [staffId, setStaffId] = useState('');
  const [due, setDue] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const submit = async () => {
    setSaving(true);
    setError('');
    try {
      const res = await api.post('/library/loans', { book_id: bookId, student_id: borrowerType === 'student' ? studentId : undefined, staff_id: borrowerType === 'staff' ? staffId : undefined, due_on: due || undefined });
      toast(`Book issued — due ${formatDate(res.due_on)}`);
      onDone();
      onClose();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };
  return (
    <Modal open onClose={onClose} title="Issue a book" footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button onClick={submit} loading={saving} disabled={!bookId || (borrowerType === 'student' ? !studentId : !staffId)}>Issue book</Button></>}>
      <div className="space-y-4">
        <Field label="Book" required>
          <Select value={bookId} onChange={(e) => setBookId(e.target.value)}>
            <option value="">Choose a book</option>
            {books.map((b) => <option key={b.id} value={b.id} disabled={Number(b.available) <= 0}>{b.title} ({b.available} available)</option>)}
          </Select>
        </Field>
        <div className="flex rounded-lg bg-slate-100 p-1 text-sm">
          {(['student', 'staff'] as const).map((t) => <button key={t} type="button" onClick={() => setBorrowerType(t)} className={`flex-1 rounded-md py-1.5 font-medium ${borrowerType === t ? 'bg-white shadow-sm' : 'text-muted'}`}>{titleCase(t)}</button>)}
        </div>
        {borrowerType === 'student' ? (
          <Field label="Student" required><StudentSelect value={studentId} onChange={setStudentId} /></Field>
        ) : (
          <Field label="Staff member" required><Select value={staffId} onChange={(e) => setStaffId(e.target.value)}><option value="">Choose</option>{staff.data?.staff.map((s: any) => <option key={s.id} value={s.id}>{s.first_name} {s.last_name}</option>)}</Select></Field>
        )}
        <Field label="Due date" hint="Defaults to the loan period in settings."><Input type="date" value={due} onChange={(e) => setDue(e.target.value)} /></Field>
        {error && <Notice tone="error">{error}</Notice>}
      </div>
    </Modal>
  );
}

/* ================================================================== */
/* Transport & boarding                                                 */
/* ================================================================== */

const ROUTE_FIELDS: FieldDef[] = [
  { key: 'name', label: 'Route name', required: true, full: true },
  { key: 'vehicle_reg', label: 'Vehicle registration' },
  { key: 'vehicle_capacity', label: 'Seats', type: 'number' },
  { key: 'driver_name', label: 'Driver' },
  { key: 'driver_phone', label: 'Driver phone' },
  { key: 'term_fee', label: 'Fee per term', type: 'number' },
  { key: 'stops', label: 'Stops (in order)', type: 'textarea' },
];
const DORM_FIELDS: FieldDef[] = [
  { key: 'name', label: 'Dormitory / house', required: true },
  { key: 'gender', label: 'For', type: 'select', options: [['female', 'Girls'], ['male', 'Boys'], ['mixed', 'Mixed']] },
  { key: 'capacity', label: 'Beds', type: 'number', required: true },
  { key: 'patron', label: 'Patron / matron' },
];

export function Transport() {
  const { user, settings } = useAuth();
  const canEdit = can(user, 'leadership');
  const canEditDorms = canDo(user, 'leadership', 'boarding');
  const routes = useRegister('/transport-routes');
  const dorms = useRegister('/dormitories');
  const [tab, setTab] = useState<'transport' | 'boarding'>('transport');
  const [editing, setEditing] = useState<{ kind: 'route' | 'dorm'; record?: any } | null>(null);
  return (
    <div>
      <PageHeader title="Transport & boarding" description="Bus routes and dormitories. Assign learners from their profile." />
      <Tabs tabs={[{ id: 'transport', label: 'Transport routes', count: routes.data?.items.length }, { id: 'boarding', label: 'Boarding', count: dorms.data?.items.length }]} value={tab} onChange={setTab} />
      {tab === 'transport' ? (
        <Section title="Routes" action={canEdit && <Button size="sm" icon={<Plus className="h-3.5 w-3.5" />} onClick={() => setEditing({ kind: 'route' })}>Add route</Button>}>
          {routes.loading && !routes.data ? <Loading /> : !routes.data.items.length ? <EmptyState icon={<Bus className="h-5 w-5" />} title="No routes yet" /> : (
            <Table>
              <thead><tr><Th>Route</Th><Th>Vehicle</Th><Th>Driver</Th><Th>Learners</Th><Th align="right">Fee / term</Th>{canEdit && <Th />}</tr></thead>
              <tbody>
                {routes.data.items.map((r: any) => (
                  <Tr key={r.id}>
                    <Td><span className="font-medium">{r.name}</span>{r.stops && <span className="block max-w-xs truncate text-xs text-muted">{r.stops}</span>}</Td>
                    <Td>{r.vehicle_reg || '—'}<span className="block text-xs text-muted">{r.vehicle_capacity ? `${r.vehicle_capacity} seats` : ''}</span></Td>
                    <Td>{r.driver_name || '—'}<span className="block text-xs text-muted">{r.driver_phone}</span></Td>
                    <Td><div className="flex items-center gap-2"><span className="tabular-nums">{r.students}{r.vehicle_capacity ? `/${r.vehicle_capacity}` : ''}</span>{r.vehicle_capacity && <Progress value={(r.students / r.vehicle_capacity) * 100} className="w-20" tone={r.students > r.vehicle_capacity ? 'rose' : 'brand'} />}</div></Td>
                    <Td align="right">{formatMoney(r.term_fee, settings.currency)}</Td>
                    {canEdit && <Td><RowActions onEdit={() => setEditing({ kind: 'route', record: r })} onDelete={() => routes.remove(r.id, r.name)} /></Td>}
                  </Tr>
                ))}
              </tbody>
            </Table>
          )}
        </Section>
      ) : (
        <Section title="Dormitories" action={canEditDorms && <Button size="sm" icon={<Plus className="h-3.5 w-3.5" />} onClick={() => setEditing({ kind: 'dorm' })}>Add dormitory</Button>}>
          {dorms.loading && !dorms.data ? <Loading /> : !dorms.data.items.length ? <EmptyState icon={<BedDouble className="h-5 w-5" />} title="No dormitories yet" /> : (
            <div className="grid gap-4 p-5 sm:grid-cols-2 xl:grid-cols-3">
              {dorms.data.items.map((d: any) => (
                <div key={d.id} className="rounded-xl border border-line p-4">
                  <div className="flex items-start justify-between">
                    <div><p className="font-semibold">{d.name}</p><p className="text-xs text-muted">{titleCase(d.gender === 'female' ? 'girls' : d.gender === 'male' ? 'boys' : 'mixed')} · {d.patron || 'No patron'}</p></div>
                    {canEditDorms && <RowActions onEdit={() => setEditing({ kind: 'dorm', record: d })} onDelete={() => dorms.remove(d.id, d.name)} />}
                  </div>
                  <div className="mt-3 flex justify-between text-xs text-muted"><span>Occupancy</span><span className="font-semibold text-ink">{d.occupants}/{d.capacity}</span></div>
                  <Progress value={(d.occupants / d.capacity) * 100} className="mt-1" tone={d.occupants > d.capacity ? 'rose' : 'brand'} />
                </div>
              ))}
            </div>
          )}
        </Section>
      )}
      {editing?.kind === 'route' && <RecordModal title={editing.record ? 'Edit route' : 'Add route'} endpoint="/transport-routes" fields={ROUTE_FIELDS} record={editing.record} onClose={() => setEditing(null)} onDone={routes.reload} />}
      {editing?.kind === 'dorm' && <RecordModal title={editing.record ? 'Edit dormitory' : 'Add dormitory'} endpoint="/dormitories" fields={DORM_FIELDS} record={editing.record} onClose={() => setEditing(null)} onDone={dorms.reload} />}
    </div>
  );
}

/* ================================================================== */
/* Welfare: discipline & clinic                                         */
/* ================================================================== */

const DISCIPLINE_FIELDS: FieldDef[] = [
  { key: 'student_id', label: 'Learner', type: 'student', required: true },
  { key: 'incident_date', label: 'Date', type: 'date' },
  { key: 'category', label: 'Category', type: 'select', options: [['Lateness', 'Lateness'], ['Absenteeism', 'Absenteeism'], ['Uniform', 'Uniform'], ['Classroom behaviour', 'Classroom behaviour'], ['Bullying', 'Bullying'], ['Fighting', 'Fighting'], ['Property damage', 'Property damage'], ['Academic dishonesty', 'Academic dishonesty'], ['Other', 'Other']] },
  { key: 'severity', label: 'Severity', type: 'select', options: [['minor', 'Minor'], ['moderate', 'Moderate'], ['major', 'Major']] },
  { key: 'description', label: 'What happened', type: 'textarea', required: true },
  { key: 'action_taken', label: 'Action taken', type: 'textarea' },
  { key: 'parent_notified', label: 'Parent has been notified (also shows the record in the parent portal)', type: 'checkbox' },
];
const CLINIC_FIELDS: FieldDef[] = [
  { key: 'student_id', label: 'Learner', type: 'student', required: true },
  { key: 'visit_date', label: 'Date', type: 'date' },
  { key: 'complaint', label: 'Complaint / symptoms', type: 'textarea', required: true },
  { key: 'treatment', label: 'Treatment given', type: 'textarea' },
  { key: 'sent_home', label: 'Sent home', type: 'checkbox' },
  { key: 'referred', label: 'Referred to hospital', type: 'checkbox' },
];

export function Welfare() {
  const [tab, setTab] = useState<'discipline' | 'clinic'>('discipline');
  const discipline = useRegister('/discipline');
  const clinic = useRegister('/clinic');
  const [editing, setEditing] = useState<{ kind: 'discipline' | 'clinic'; record?: any } | null>(null);
  return (
    <div>
      <PageHeader title="Discipline & health" description="Pastoral care records, visible only to staff who need them." actions={<Button icon={<Plus className="h-4 w-4" />} onClick={() => setEditing({ kind: tab })}>{tab === 'discipline' ? 'Record incident' : 'Record clinic visit'}</Button>} />
      <Tabs tabs={[{ id: 'discipline', label: 'Discipline', count: discipline.data?.items.length }, { id: 'clinic', label: 'Clinic visits', count: clinic.data?.items.length }]} value={tab} onChange={setTab} />
      {tab === 'discipline' ? (
        <Card padded={false}>
          {discipline.loading && !discipline.data ? <Loading /> : !discipline.data.items.length ? <EmptyState icon={<ShieldAlert className="h-5 w-5" />} title="No incidents recorded" /> : (
            <Table>
              <thead><tr><Th>Date</Th><Th>Learner</Th><Th>Incident</Th><Th>Severity</Th><Th>Parent</Th><Th /></tr></thead>
              <tbody>
                {discipline.data.items.map((d: any) => (
                  <Tr key={d.id}>
                    <Td className="whitespace-nowrap text-muted">{formatDate(d.incident_date)}</Td>
                    <Td><Link to={`/app/students/${d.student_id}`} className="font-medium hover:text-brand-700">{d.student_name}</Link><span className="block text-xs text-muted">{d.class_name}</span></Td>
                    <Td className="max-w-sm"><span className="font-medium">{d.category}</span><span className="block truncate text-xs text-muted">{d.description}</span></Td>
                    <Td><Badge tone={d.severity === 'major' ? 'red' : d.severity === 'moderate' ? 'gold' : 'neutral'}>{titleCase(d.severity)}</Badge></Td>
                    <Td>{d.parent_notified ? <Badge tone="green">Notified</Badge> : <Badge>Not yet</Badge>}</Td>
                    <Td><RowActions onEdit={() => setEditing({ kind: 'discipline', record: d })} onDelete={() => discipline.remove(d.id, 'this record')} /></Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
          )}
        </Card>
      ) : (
        <Card padded={false}>
          {clinic.loading && !clinic.data ? <Loading /> : !clinic.data.items.length ? <EmptyState icon={<HeartPulse className="h-5 w-5" />} title="No clinic visits recorded" /> : (
            <Table>
              <thead><tr><Th>Date</Th><Th>Learner</Th><Th>Complaint</Th><Th>Outcome</Th><Th /></tr></thead>
              <tbody>
                {clinic.data.items.map((c: any) => (
                  <Tr key={c.id}>
                    <Td className="whitespace-nowrap text-muted">{formatDate(c.visit_date)}</Td>
                    <Td><Link to={`/app/students/${c.student_id}`} className="font-medium hover:text-brand-700">{c.student_name}</Link><span className="block text-xs text-muted">{c.class_name}{c.allergies ? ` · ⚠ ${c.allergies}` : ''}</span></Td>
                    <Td className="max-w-sm"><span className="block truncate">{c.complaint}</span><span className="block truncate text-xs text-muted">{c.treatment}</span></Td>
                    <Td><div className="flex flex-wrap gap-1">{c.sent_home && <Badge tone="gold">Sent home</Badge>}{c.referred && <Badge tone="red">Referred</Badge>}{!c.sent_home && !c.referred && <Badge tone="green">Back to class</Badge>}</div></Td>
                    <Td><RowActions onEdit={() => setEditing({ kind: 'clinic', record: c })} onDelete={() => clinic.remove(c.id, 'this visit')} /></Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
          )}
        </Card>
      )}
      {editing?.kind === 'discipline' && <RecordModal title={editing.record ? 'Edit incident' : 'Record an incident'} endpoint="/discipline" fields={DISCIPLINE_FIELDS} record={editing.record} onClose={() => setEditing(null)} onDone={discipline.reload} />}
      {editing?.kind === 'clinic' && <RecordModal title={editing.record ? 'Edit clinic visit' : 'Record a clinic visit'} endpoint="/clinic" fields={CLINIC_FIELDS} record={editing.record} onClose={() => setEditing(null)} onDone={clinic.reload} />}
    </div>
  );
}
