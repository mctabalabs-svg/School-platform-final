import { FormEvent, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Download, FileText, Layers, MessageSquare, Plus, Printer, Receipt, Trash2, Wallet } from 'lucide-react';
import { useAuth, useReadOnly } from '../../lib/auth';
import { api, qs } from '../../lib/api';
import { useApi, useDebounced } from '../../lib/useApi';
import { downloadCsv, formatDate, formatMoney, formatMoneyCompact, fullName, methodLabel, titleCase, todayIso } from '../../lib/format';
import {
  BarChart,
  Badge,
  Button,
  Card,
  CardHeader,
  EmptyState,
  ErrorState,
  Field,
  HBarList,
  Input,
  Loading,
  Modal,
  Notice,
  PageHeader,
  Progress,
  SearchInput,
  Select,
  Stat,
  Table,
  Tabs,
  Td,
  Textarea,
  Th,
  Tr,
  statusTone,
  useConfirm,
  useToast,
} from '../../ui';

type Tab = 'overview' | 'structures' | 'invoices' | 'payments' | 'balances' | 'expenses';

export default function Finance() {
  const [params, setParams] = useSearchParams();
  const tab = (params.get('tab') as Tab) || 'overview';
  const [recording, setRecording] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const readOnly = useReadOnly();
  return (
    <div>
      <PageHeader
        title="Fees & finance"
        description={readOnly ? 'Board view: billing, collections, receipts and expenses (view-only).' : 'Billing, collections, receipts and expenses.'}
        actions={!readOnly && <Button icon={<Plus className="h-4 w-4" />} onClick={() => setRecording(true)}>Record payment</Button>}
      />
      <Tabs
        tabs={[
          { id: 'overview', label: 'Overview' },
          { id: 'structures', label: 'Fee structures' },
          { id: 'invoices', label: 'Invoices' },
          { id: 'payments', label: 'Payments' },
          { id: 'balances', label: 'Balances & defaulters' },
          { id: 'expenses', label: 'Expenses' },
        ]}
        value={tab}
        onChange={(t) => setParams({ tab: t })}
      />
      <div key={refresh}>
        {tab === 'overview' && <Overview />}
        {tab === 'structures' && <Structures />}
        {tab === 'invoices' && <Invoices />}
        {tab === 'payments' && <Payments />}
        {tab === 'balances' && <Balances />}
        {tab === 'expenses' && <Expenses />}
      </div>
      {recording && <RecordPaymentModal onClose={() => setRecording(false)} onDone={() => setRefresh((r) => r + 1)} />}
    </div>
  );
}

/* ------------------------------------------------------------------ */

function Overview() {
  const { data, loading, error, reload } = useApi<any>('/finance/summary');
  if (loading && !data) return <Loading />;
  if (error) return <ErrorState message={error} onRetry={reload} />;
  const c = data.currency;
  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Collected (all time)" value={formatMoneyCompact(data.collected_all, c)} icon={<Wallet className="h-4 w-4" />} hint={data.collection_rate !== null ? `${data.collection_rate}% of ${formatMoneyCompact(data.billed_all, c)} billed` : 'Nothing billed yet'} />
        <Stat label="Outstanding" value={formatMoneyCompact(data.outstanding, c)} icon={<FileText className="h-4 w-4" />} tone="rose" hint="Across all active invoices" />
        <Stat label="This month" value={formatMoneyCompact(data.collected_month, c)} icon={<Receipt className="h-4 w-4" />} tone="gold" hint={`${formatMoney(data.collected_today, c)} today`} />
        <Stat label="Expenses this month" value={formatMoneyCompact(data.expenses_month, c)} icon={<Layers className="h-4 w-4" />} tone="sky" hint={`Net ${formatMoneyCompact(data.collected_month - data.expenses_month, c)}`} />
      </div>
      <div className="grid gap-6 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader title="Collections by month" description="Last 12 months" />
          <BarChart label="Fee collections by month" data={data.monthly.map((m: any) => ({ label: new Date(`${m.month}-01T00:00:00`).toLocaleDateString('en-KE', { month: 'short' }), value: Number(m.amount), sublabel: new Date(`${m.month}-01T00:00:00`).toLocaleDateString('en-KE', { month: 'long', year: 'numeric' }) }))} format={(v) => formatMoney(v, c)} />
        </Card>
        <Card>
          <CardHeader title="How parents pay" description="Last 90 days" />
          <HBarList items={data.by_method.map((m: any) => ({ label: methodLabel(m.method), value: Number(m.amount), hint: `· ${m.count}` }))} format={(v) => formatMoneyCompact(v, c)} />
        </Card>
      </div>
      <Card padded={false}>
        <div className="border-b border-line px-5 py-4"><h3 className="text-sm font-semibold">Collection rate by class</h3></div>
        <Table>
          <thead><tr><Th>Class</Th><Th align="right">Billed</Th><Th align="right">Paid</Th><Th align="right">Outstanding</Th><Th className="w-56">Collected</Th></tr></thead>
          <tbody>
            {data.by_class.map((row: any) => {
              const pct = Number(row.billed) ? (Number(row.paid) / Number(row.billed)) * 100 : 0;
              return (
                <Tr key={row.id}>
                  <Td className="font-medium">{row.class_name}</Td>
                  <Td align="right">{formatMoney(row.billed, c)}</Td>
                  <Td align="right">{formatMoney(row.paid, c)}</Td>
                  <Td align="right" className="text-rose-700">{formatMoney(Math.max(0, row.billed - row.paid), c)}</Td>
                  <Td><div className="flex items-center gap-2"><Progress value={pct} tone={pct >= 75 ? 'brand' : pct >= 50 ? 'gold' : 'rose'} /><span className="w-10 text-right text-xs tabular-nums text-muted">{Math.round(pct)}%</span></div></Td>
                </Tr>
              );
            })}
          </tbody>
        </Table>
      </Card>
    </div>
  );
}

/* ------------------------------------------------------------------ */

function Structures() {
  const { settings } = useAuth();
  const toast = useToast();
  const confirm = useConfirm();
  const { data, loading, reload } = useApi<any>('/fee-structures');
  const [editing, setEditing] = useState<any>(null);
  const [billing, setBilling] = useState<string | null>(null);
  const readOnly = useReadOnly();
  const bill = async (s: any) => {
    const ok = await confirm({
      title: `Bill “${s.name}”?`,
      message: `Every active ${s.grade || ''} ${s.boarding_status ? `${s.boarding_status} ` : ''}learner who hasn’t been billed from this structure will get an invoice of ${formatMoney(s.total, settings.currency)}. Learners already billed are skipped.`,
      confirmLabel: 'Issue invoices',
    });
    if (ok === false) return;
    setBilling(s.id);
    try {
      const res = await api.post(`/fee-structures/${s.id}/invoice`, {});
      toast(res.issued ? `${res.issued} invoices issued` : 'Everyone matching this structure is already billed', res.issued ? 'success' : 'info');
      void reload();
    } catch (err: any) {
      toast(err.message, 'error');
    } finally {
      setBilling(null);
    }
  };
  return (
    <div>
      {!readOnly && <div className="mb-4 flex justify-end"><Button icon={<Plus className="h-4 w-4" />} onClick={() => setEditing({})}>New fee structure</Button></div>}
      {loading && !data ? <Loading /> : !data.structures.length ? (
        <Card><EmptyState icon={<Layers className="h-5 w-5" />} title="No fee structures yet" description="Define what each grade pays per term — tuition, lunch, activity fees — then bill every learner in one click." action={<Button onClick={() => setEditing({})}>Create fee structure</Button>} /></Card>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {data.structures.map((s: any) => (
            <Card key={s.id}>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="font-semibold text-ink">{s.name}</h3>
                  <p className="text-xs text-muted">{s.term_name} · {s.grade || 'All grades'} · {s.boarding_status ? titleCase(s.boarding_status) + 's' : 'Day & boarding'}{s.due_date ? ` · due ${formatDate(s.due_date)}` : ''}</p>
                </div>
                <p className="text-lg font-semibold tabular-nums">{formatMoney(s.total, settings.currency)}</p>
              </div>
              <ul className="mt-4 divide-y divide-line text-sm">
                {s.items.map((i: any) => (
                  <li key={i.id} className="flex justify-between py-1.5"><span>{i.name}{i.is_optional && <Badge className="ml-2">Optional</Badge>}</span><span className="tabular-nums text-muted">{formatMoney(i.amount, settings.currency)}</span></li>
                ))}
              </ul>
              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-4">
                <span className="text-xs text-muted">{s.invoices_issued} invoices issued</span>
                {!readOnly && <div className="flex gap-2">
                  <Button size="sm" variant="ghost" onClick={() => setEditing(s)}>Edit</Button>
                  <Button size="sm" variant="ghost" icon={<Trash2 className="h-3.5 w-3.5" />} aria-label="Delete" onClick={async () => {
                    if ((await confirm({ title: 'Delete this fee structure?', danger: true, confirmLabel: 'Delete' })) === false) return;
                    try { await api.del(`/fee-structures/${s.id}`); toast('Deleted'); void reload(); } catch (e: any) { toast(e.message, 'error'); }
                  }} />
                  <Button size="sm" onClick={() => bill(s)} loading={billing === s.id}>Bill learners</Button>
                </div>}
              </div>
            </Card>
          ))}
        </div>
      )}
      {editing && <StructureModal structure={editing} onClose={() => setEditing(null)} onDone={reload} />}
    </div>
  );
}

function StructureModal({ structure, onClose, onDone }: { structure: any; onClose: () => void; onDone: () => void }) {
  const { settings } = useAuth();
  const toast = useToast();
  const years = useApi<any>('/academic-years');
  const classes = useApi<any>('/classes');
  const grades = [...new Set((classes.data?.classes || []).map((c: any) => c.grade))] as string[];
  const [form, setForm] = useState({ name: structure.name || '', term_id: structure.term_id || '', grade: structure.grade || '', boarding_status: structure.boarding_status || '', due_date: structure.due_date ? String(structure.due_date).slice(0, 10) : '' });
  const [items, setItems] = useState<Array<{ name: string; amount: string; is_optional: boolean }>>(structure.items?.map((i: any) => ({ name: i.name, amount: String(Number(i.amount)), is_optional: i.is_optional })) || [{ name: 'Tuition', amount: '', is_optional: false }]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const total = items.reduce((s, i) => s + (i.is_optional ? 0 : Number(i.amount) || 0), 0);
  const terms = years.data?.terms || [];
  const termValue = form.term_id || terms.find((t: any) => t.is_active)?.id || '';

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const payload = { ...form, term_id: termValue, items: items.filter((i) => i.name.trim()).map((i) => ({ ...i, amount: Number(i.amount) })) };
      if (structure.id) await api.put(`/fee-structures/${structure.id}`, payload);
      else await api.post('/fee-structures', payload);
      toast('Fee structure saved');
      onDone();
      onClose();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };
  return (
    <Modal open onClose={onClose} size="lg" title={structure.id ? 'Edit fee structure' : 'New fee structure'} footer={<><span className="mr-auto self-center text-sm">Total per learner: <strong>{formatMoney(total, settings.currency)}</strong></span><Button variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" form="fs-form" loading={saving}>Save</Button></>}>
      <form id="fs-form" onSubmit={submit} className="space-y-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name" required className="sm:col-span-2"><Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required placeholder="e.g. Grade 7 day scholars — Term 1" /></Field>
          <Field label="Term" required><Select value={termValue} onChange={(e) => setForm({ ...form, term_id: e.target.value })} required>{terms.map((t: any) => <option key={t.id} value={t.id}>{t.name}</option>)}</Select></Field>
          <Field label="Due date"><Input type="date" value={form.due_date} onChange={(e) => setForm({ ...form, due_date: e.target.value })} /></Field>
          <Field label="Applies to grade"><Select value={form.grade} onChange={(e) => setForm({ ...form, grade: e.target.value })}><option value="">All grades</option>{grades.map((g) => <option key={g}>{g}</option>)}</Select></Field>
          <Field label="Day / boarding"><Select value={form.boarding_status} onChange={(e) => setForm({ ...form, boarding_status: e.target.value })}><option value="">Both</option><option value="day">Day scholars</option><option value="boarder">Boarders</option></Select></Field>
        </div>
        <div>
          <p className="mb-2 text-xs font-semibold text-ink/80">Fee items</p>
          <div className="space-y-2">
            {items.map((item, i) => (
              <div key={i} className="grid grid-cols-[1fr_140px_auto_auto] items-center gap-2">
                <Input value={item.name} onChange={(e) => setItems(items.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} placeholder="Item" aria-label="Item name" />
                <Input type="number" min={0} value={item.amount} onChange={(e) => setItems(items.map((x, j) => (j === i ? { ...x, amount: e.target.value } : x)))} placeholder="Amount" aria-label="Amount" />
                <label className="flex items-center gap-1.5 text-xs text-muted"><input type="checkbox" checked={item.is_optional} onChange={(e) => setItems(items.map((x, j) => (j === i ? { ...x, is_optional: e.target.checked } : x)))} className="accent-brand-600" /> Optional</label>
                <Button size="sm" variant="ghost" aria-label="Remove item" icon={<Trash2 className="h-3.5 w-3.5" />} onClick={() => setItems(items.filter((_, j) => j !== i))} />
              </div>
            ))}
          </div>
          <Button size="sm" variant="secondary" className="mt-2" icon={<Plus className="h-3.5 w-3.5" />} onClick={() => setItems([...items, { name: '', amount: '', is_optional: false }])}>Add item</Button>
          <p className="mt-2 text-xs text-muted">Optional items (e.g. transport, swimming) are listed but not billed automatically.</p>
        </div>
        {error && <Notice tone="error">{error}</Notice>}
      </form>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */

function Invoices() {
  const { settings } = useAuth();
  const toast = useToast();
  const confirm = useConfirm();
  const [status, setStatus] = useState('issued');
  const [search, setSearch] = useState('');
  const { data, loading, reload } = useApi<any>(`/invoices${qs({ status })}`);
  const [creating, setCreating] = useState(false);
  const readOnly = useReadOnly();
  const rows = useMemo(() => (data?.invoices || []).filter((i: any) => !search || `${i.student_name} ${i.admission_no} ${i.invoice_no}`.toLowerCase().includes(search.toLowerCase())), [data, search]);
  return (
    <div>
      <div className="mb-4 flex flex-wrap gap-3">
        <SearchInput value={search} onChange={setSearch} placeholder="Search invoices" className="max-w-sm flex-1" />
        <Select value={status} onChange={(e) => setStatus(e.target.value)} className="w-40" aria-label="Status"><option value="issued">Issued</option><option value="void">Voided</option><option value="">All</option></Select>
        {!readOnly && <Button variant="secondary" icon={<Plus className="h-4 w-4" />} onClick={() => setCreating(true)} className="ml-auto">One-off invoice</Button>}
      </div>
      <Card padded={false}>
        {loading && !data ? <Loading /> : !rows.length ? <EmptyState icon={<FileText className="h-5 w-5" />} title="No invoices" description="Bill learners from a fee structure, or raise a one-off invoice for uniforms, trips or damages." /> : (
          <Table>
            <thead><tr><Th>Invoice</Th><Th>Learner</Th><Th>Term</Th><Th>Due</Th><Th align="right">Amount</Th><Th>Status</Th><Th /></tr></thead>
            <tbody>
              {rows.map((i: any) => (
                <Tr key={i.id}>
                  <Td className="font-medium tabular-nums">{i.invoice_no}</Td>
                  <Td><Link to={`/app/students/${i.student_id}`} className="hover:text-brand-700">{i.student_name}</Link><span className="block text-xs text-muted">{i.admission_no} · {i.class_name}</span></Td>
                  <Td className="text-muted">{i.term_name || '—'}</Td>
                  <Td className="text-muted">{formatDate(i.due_date)}</Td>
                  <Td align="right" className="font-semibold">{formatMoney(i.total, settings.currency)}</Td>
                  <Td><Badge tone={statusTone(i.status)}>{titleCase(i.status)}</Badge></Td>
                  <Td align="right">
                    {i.status === 'issued' && !readOnly && <Button size="sm" variant="ghost" onClick={async () => {
                      const reason = await confirm({ title: `Void ${i.invoice_no}?`, message: 'The amount is removed from the learner’s balance. This is recorded in the audit log.', requireReason: true, danger: true, confirmLabel: 'Void invoice' });
                      if (reason === false) return;
                      try { await api.post(`/invoices/${i.id}/void`, { reason }); toast('Invoice voided'); void reload(); } catch (e: any) { toast(e.message, 'error'); }
                    }}>Void</Button>}
                  </Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
      {creating && <InvoiceModal onClose={() => setCreating(false)} onDone={reload} />}
    </div>
  );
}

export function StudentSelect({ value, onChange }: { value: string; onChange: (id: string, student?: any) => void }) {
  const [search, setSearch] = useState('');
  const debounced = useDebounced(search);
  const { data } = useApi<any>(debounced.length >= 2 ? `/students${qs({ search: debounced, limit: 20 })}` : null);
  const [picked, setPicked] = useState<any>(null);
  if (value && picked) {
    return (
      <div className="flex items-center justify-between rounded-lg border border-line bg-paper px-3 py-2 text-sm">
        <span><strong>{fullName(picked)}</strong> <span className="text-muted">· {picked.student_id} · {picked.class_name}</span></span>
        <button type="button" className="text-xs font-semibold text-brand-700" onClick={() => { setPicked(null); onChange(''); }}>Change</button>
      </div>
    );
  }
  return (
    <div className="relative">
      <SearchInput value={search} onChange={setSearch} placeholder="Type a name or admission number" />
      {data?.students?.length > 0 && (
        <ul className="absolute z-10 mt-1 max-h-60 w-full overflow-y-auto rounded-xl border border-line bg-white shadow-pop">
          {data.students.map((s: any) => (
            <li key={s.id}>
              <button type="button" className="flex w-full justify-between px-3 py-2 text-left text-sm hover:bg-brand-50" onClick={() => { setPicked(s); onChange(s.id, s); setSearch(''); }}>
                <span>{fullName(s)}</span><span className="text-xs text-muted">{s.student_id} · {s.class_name}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function InvoiceModal({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [studentId, setStudentId] = useState('');
  const [lines, setLines] = useState([{ description: '', amount: '' }]);
  const [due, setDue] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const submit = async () => {
    setSaving(true);
    setError('');
    try {
      await api.post('/invoices', { student_id: studentId, due_date: due || undefined, notes, lines: lines.filter((l) => l.description).map((l) => ({ ...l, amount: Number(l.amount) })) });
      toast('Invoice created');
      onDone();
      onClose();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };
  return (
    <Modal open onClose={onClose} title="One-off invoice" description="Use a negative amount for a discount or bursary." footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button onClick={submit} loading={saving} disabled={!studentId}>Create invoice</Button></>}>
      <div className="space-y-4">
        <Field label="Learner" required><StudentSelect value={studentId} onChange={setStudentId} /></Field>
        <div className="space-y-2">
          {lines.map((l, i) => (
            <div key={i} className="grid grid-cols-[1fr_140px] gap-2">
              <Input value={l.description} onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, description: e.target.value } : x)))} placeholder="e.g. School trip to Naivasha" aria-label="Description" />
              <Input type="number" value={l.amount} onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, amount: e.target.value } : x)))} placeholder="Amount" aria-label="Amount" />
            </div>
          ))}
          <Button size="sm" variant="secondary" icon={<Plus className="h-3.5 w-3.5" />} onClick={() => setLines([...lines, { description: '', amount: '' }])}>Add line</Button>
        </div>
        <Field label="Due date"><Input type="date" value={due} onChange={(e) => setDue(e.target.value)} /></Field>
        <Field label="Notes"><Textarea value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
        {error && <Notice tone="error">{error}</Notice>}
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */

function Payments() {
  const { settings } = useAuth();
  const toast = useToast();
  const confirm = useConfirm();
  const [method, setMethod] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const readOnly = useReadOnly();
  const { data, loading, reload } = useApi<any>(`/payments${qs({ method, from, to })}`);
  const total = (data?.payments || []).filter((p: any) => p.status === 'completed').reduce((s: number, p: any) => s + Number(p.amount), 0);
  return (
    <div>
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <Select value={method} onChange={(e) => setMethod(e.target.value)} className="w-40" aria-label="Method"><option value="">All methods</option>{['mpesa', 'cash', 'bank', 'cheque', 'card', 'other'].map((m) => <option key={m} value={m}>{m === 'mpesa' ? 'M-Pesa' : titleCase(m)}</option>)}</Select>
        <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="w-40" aria-label="From" />
        <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="w-40" aria-label="To" />
        <span className="text-sm text-muted">Total: <strong className="text-ink">{formatMoney(total, settings.currency)}</strong></span>
        <Button variant="secondary" className="ml-auto" icon={<Download className="h-4 w-4" />} disabled={!data?.payments?.length} onClick={() => downloadCsv('payments.csv', data.payments.map((p: any) => ({ receipt: p.receipt_no, date: String(p.paid_at).slice(0, 10), learner: p.student_name, admission_no: p.admission_no, class: p.class_name, method: p.method, reference: p.reference, amount: p.amount, status: p.status, received_by: p.received_by })))}>Export</Button>
      </div>
      <Card padded={false}>
        {loading && !data ? <Loading /> : !data.payments.length ? <EmptyState icon={<Receipt className="h-5 w-5" />} title="No payments found" /> : (
          <Table>
            <thead><tr><Th>Receipt</Th><Th>Date</Th><Th>Learner</Th><Th>Method</Th><Th align="right">Amount</Th><Th>Status</Th><Th /></tr></thead>
            <tbody>
              {data.payments.map((p: any) => (
                <Tr key={p.id}>
                  <Td><Link to={`/app/receipts/${p.id}`} className="font-medium tabular-nums text-brand-700 hover:underline">{p.receipt_no}</Link></Td>
                  <Td className="text-muted">{formatDate(p.paid_at)}</Td>
                  <Td>{p.student_name}<span className="block text-xs text-muted">{p.admission_no} · {p.class_name}</span></Td>
                  <Td>{p.method === 'mpesa' ? 'M-Pesa' : titleCase(p.method)}<span className="block text-xs text-muted">{p.reference}</span></Td>
                  <Td align="right" className="font-semibold">{formatMoney(p.amount, settings.currency)}</Td>
                  <Td><Badge tone={statusTone(p.status)}>{titleCase(p.status)}</Badge></Td>
                  <Td align="right">
                    {p.status === 'completed' && !readOnly && <Button size="sm" variant="ghost" onClick={async () => {
                      const reason = await confirm({ title: `Reverse ${p.receipt_no}?`, message: `${formatMoney(p.amount, settings.currency)} will be added back to ${p.student_name}’s balance.`, requireReason: true, danger: true, confirmLabel: 'Reverse payment' });
                      if (reason === false) return;
                      try { await api.post(`/payments/${p.id}/reverse`, { reason }); toast('Payment reversed'); void reload(); } catch (e: any) { toast(e.message, 'error'); }
                    }}>Reverse</Button>}
                  </Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </div>
  );
}

export function RecordPaymentModal({ student, onClose, onDone }: { student?: any; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const navigate = useNavigate();
  const [studentId, setStudentId] = useState(student?.id || '');
  const [form, setForm] = useState({ amount: '', method: 'cash', reference: '', paid_at: todayIso(), payer_name: '', notes: '' });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const set = (k: string) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const res = await api.post('/payments', { ...form, student_id: studentId, amount: Number(form.amount) });
      toast(`Receipt ${res.receipt_no} issued`);
      onDone();
      navigate(`/app/receipts/${res.id}`);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };
  return (
    <Modal open onClose={onClose} title="Record a payment" description={student ? `${fullName(student)} · ${student.student_id}` : 'For cash, bank deposits, cheques or paybill payments received outside the portal.'} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" form="pay-form" loading={saving} disabled={!studentId}>Save & issue receipt</Button></>}>
      <form id="pay-form" onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
        {!student && <Field label="Learner" required className="sm:col-span-2"><StudentSelect value={studentId} onChange={setStudentId} /></Field>}
        <Field label="Amount" required><Input type="number" min={1} value={form.amount} onChange={set('amount')} required /></Field>
        <Field label="Method"><Select value={form.method} onChange={set('method')}><option value="cash">Cash</option><option value="mpesa">M-Pesa (paybill)</option><option value="bank">Bank deposit / transfer</option><option value="cheque">Cheque</option><option value="card">Card</option><option value="other">Other</option></Select></Field>
        <Field label={form.method === 'mpesa' ? 'M-Pesa code' : form.method === 'cheque' ? 'Cheque number' : 'Reference'} required={form.method !== 'cash'}><Input value={form.reference} onChange={set('reference')} required={form.method !== 'cash'} /></Field>
        <Field label="Date received"><Input type="date" value={form.paid_at} max={todayIso()} onChange={set('paid_at')} /></Field>
        <Field label="Paid by"><Input value={form.payer_name} onChange={set('payer_name')} placeholder="Name of payer" /></Field>
        <Field label="Notes"><Input value={form.notes} onChange={set('notes')} /></Field>
        {error && <Notice tone="error" className="sm:col-span-2">{error}</Notice>}
      </form>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */

function Balances() {
  const { settings, user } = useAuth();
  const toast = useToast();
  const confirm = useConfirm();
  const classes = useApi<any>('/classes');
  const [classId, setClassId] = useState('');
  const readOnly = useReadOnly();
  const { data, loading } = useApi<any>(`/balances${qs({ class_id: classId })}`);
  const total = (data?.balances || []).reduce((s: number, b: any) => s + Number(b.balance), 0);
  const remind = async () => {
    const ok = await confirm({ title: 'Send fee reminders by SMS?', message: 'Every guardian of a learner with an outstanding balance will receive a polite reminder.', confirmLabel: 'Send reminders' });
    if (ok === false) return;
    try {
      const res = await api.post('/messages', { channel: 'sms', audience: 'fee_defaulters', body: `Dear parent, this is a friendly reminder that school fees are outstanding. Kindly clear the balance via M-Pesa or at the bursar's office. Thank you. — ${user?.school_name || 'School office'}` });
      toast(res.configured ? `${res.delivered} of ${res.recipients} reminders sent` : `${res.recipients} reminders queued (SMS provider not configured)`, res.configured ? 'success' : 'info');
    } catch (e: any) {
      toast(e.message, 'error');
    }
  };
  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Select value={classId} onChange={(e) => setClassId(e.target.value)} className="max-w-xs" aria-label="Class"><option value="">All classes</option>{classes.data?.classes.map((c: any) => <option key={c.id} value={c.id}>{c.title}</option>)}</Select>
        <span className="text-sm text-muted">{data?.balances.length ?? '…'} learners owe <strong className="text-rose-700">{formatMoney(total, settings.currency)}</strong></span>
        <div className="ml-auto flex gap-2">
          <Button variant="secondary" icon={<Download className="h-4 w-4" />} disabled={!data?.balances.length} onClick={() => downloadCsv('fee-balances.csv', data.balances.map((b: any) => ({ admission_no: b.student_id, name: `${b.first_name} ${b.last_name}`, class: b.class_name, guardian: b.guardian_name, phone: b.guardian_phone, billed: b.billed, paid: b.paid, balance: b.balance })))}>Export</Button>
          {!readOnly && <Button icon={<MessageSquare className="h-4 w-4" />} onClick={remind} disabled={!data?.balances.length}>SMS reminders</Button>}
        </div>
      </div>
      <Card padded={false}>
        {loading && !data ? <Loading /> : !data.balances.length ? <EmptyState icon={<Wallet className="h-5 w-5" />} title="No outstanding balances" description="Every learner in this view is fully paid up." /> : (
          <Table>
            <thead><tr><Th>Learner</Th><Th>Class</Th><Th>Guardian</Th><Th align="right">Billed</Th><Th align="right">Paid</Th><Th align="right">Balance</Th><Th /></tr></thead>
            <tbody>
              {data.balances.map((b: any) => (
                <Tr key={b.id}>
                  <Td><Link to={`/app/students/${b.id}`} className="font-medium hover:text-brand-700">{b.first_name} {b.last_name}</Link><span className="block text-xs text-muted">{b.student_id}</span></Td>
                  <Td className="text-muted">{b.class_name}</Td>
                  <Td>{b.guardian_name}<span className="block text-xs text-muted">{b.guardian_phone}</span></Td>
                  <Td align="right">{formatMoney(b.billed, settings.currency)}</Td>
                  <Td align="right">{formatMoney(b.paid, settings.currency)}</Td>
                  <Td align="right" className="font-semibold text-rose-700">{formatMoney(b.balance, settings.currency)}</Td>
                  <Td align="right"><Link to={`/app/statements/${b.id}`} className="text-xs font-semibold text-brand-700">Statement</Link></Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </div>
  );
}

/* ------------------------------------------------------------------ */

const EXPENSE_CATEGORIES = ['Salaries', 'Food & kitchen', 'Utilities', 'Maintenance', 'Transport', 'Teaching materials', 'Stationery', 'Exams', 'Events', 'Other'];

function Expenses() {
  const { settings } = useAuth();
  const toast = useToast();
  const confirm = useConfirm();
  const { data, loading, reload } = useApi<any>('/expenses');
  const [adding, setAdding] = useState(false);
  const readOnly = useReadOnly();
  const [form, setForm] = useState({ category: 'Utilities', description: '', amount: '', spent_on: todayIso(), payee: '', reference: '' });
  const [saving, setSaving] = useState(false);
  const byCategory = useMemo(() => {
    const map = new Map<string, number>();
    for (const e of data?.expenses || []) map.set(e.category, (map.get(e.category) || 0) + Number(e.amount));
    return [...map.entries()].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value);
  }, [data]);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api.post('/expenses', { ...form, amount: Number(form.amount) });
      toast('Expense recorded');
      setAdding(false);
      setForm({ ...form, description: '', amount: '', payee: '', reference: '' });
      void reload();
    } catch (err: any) {
      toast(err.message, 'error');
    } finally {
      setSaving(false);
    }
  };
  return (
    <div className="grid gap-6 xl:grid-cols-[1fr_320px]">
      <Card padded={false}>
        <div className="flex items-center justify-between border-b border-line px-5 py-4"><h3 className="text-sm font-semibold">Expenses</h3>{!readOnly && <Button size="sm" icon={<Plus className="h-3.5 w-3.5" />} onClick={() => setAdding(true)}>Record expense</Button>}</div>
        {loading && !data ? <Loading /> : !data.expenses.length ? <EmptyState title="No expenses recorded" /> : (
          <Table>
            <thead><tr><Th>Date</Th><Th>Category</Th><Th>Description</Th><Th>Payee</Th><Th align="right">Amount</Th><Th /></tr></thead>
            <tbody>
              {data.expenses.map((e: any) => (
                <Tr key={e.id}>
                  <Td className="text-muted">{formatDate(e.spent_on)}</Td>
                  <Td><Badge>{e.category}</Badge></Td>
                  <Td>{e.description}{e.reference && <span className="block text-xs text-muted">Ref {e.reference}</span>}</Td>
                  <Td className="text-muted">{e.payee || '—'}</Td>
                  <Td align="right" className="font-semibold">{formatMoney(e.amount, settings.currency)}</Td>
                  <Td align="right">{!readOnly && <Button size="sm" variant="ghost" aria-label="Delete" icon={<Trash2 className="h-3.5 w-3.5" />} onClick={async () => {
                    if ((await confirm({ title: 'Delete this expense?', danger: true, confirmLabel: 'Delete' })) === false) return;
                    try { await api.del(`/expenses/${e.id}`); void reload(); } catch (err: any) { toast(err.message, 'error'); }
                  }} />}</Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
      <Card className="h-fit"><CardHeader title="By category" /><HBarList items={byCategory} format={(v) => formatMoneyCompact(v, settings.currency)} /></Card>
      <Modal open={adding} onClose={() => setAdding(false)} title="Record an expense" footer={<><Button variant="secondary" onClick={() => setAdding(false)}>Cancel</Button><Button type="submit" form="exp-form" loading={saving}>Save</Button></>}>
        <form id="exp-form" onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
          <Field label="Category"><Select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>{EXPENSE_CATEGORIES.map((c) => <option key={c}>{c}</option>)}</Select></Field>
          <Field label="Amount" required><Input type="number" min={1} value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} required /></Field>
          <Field label="Description" required className="sm:col-span-2"><Input value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} required /></Field>
          <Field label="Date"><Input type="date" value={form.spent_on} max={todayIso()} onChange={(e) => setForm({ ...form, spent_on: e.target.value })} /></Field>
          <Field label="Payee"><Input value={form.payee} onChange={(e) => setForm({ ...form, payee: e.target.value })} /></Field>
          <Field label="Reference / voucher no." className="sm:col-span-2"><Input value={form.reference} onChange={(e) => setForm({ ...form, reference: e.target.value })} /></Field>
        </form>
      </Modal>
    </div>
  );
}

/* ================================================================== */
/* Printable documents                                                  */
/* ================================================================== */

export function ReceiptPage() {
  const { id } = useParams();
  const { data, loading, error } = useApi<any>(`/payments/${id}/receipt`);
  if (loading) return <Loading />;
  if (error) return <ErrorState message={error} />;
  const p = data.payment;
  const s = data.school;
  return (
    <div>
      <div className="no-print mb-4 flex items-center justify-between">
        <button type="button" onClick={() => window.history.back()} className="inline-flex items-center gap-1.5 text-sm text-muted hover:text-ink"><ArrowLeft className="h-4 w-4" /> Back</button>
        <Button icon={<Printer className="h-4 w-4" />} onClick={() => window.print()}>Print receipt</Button>
      </div>
      <article className="print-sheet mx-auto max-w-xl rounded-2xl border border-line bg-white p-8 shadow-card">
        <header className="border-b-2 border-brand-800 pb-4 text-center">
          {s.logo_url && <img src={s.logo_url} alt="" className="mx-auto mb-2 h-14 object-contain" />}
          <h1 className="font-display text-xl font-semibold text-brand-900">{s.name}</h1>
          <p className="text-xs text-muted">{[s.address, s.phone, s.email].filter(Boolean).join(' · ')}</p>
        </header>
        <div className="mt-5 flex items-center justify-between">
          <h2 className="text-sm font-bold uppercase tracking-wider text-gold-600">Official receipt</h2>
          <Badge tone={statusTone(p.status)}>{titleCase(p.status)}</Badge>
        </div>
        <dl className="mt-4 grid grid-cols-2 gap-y-3 text-sm">
          <dt className="text-muted">Receipt no.</dt><dd className="text-right font-semibold tabular-nums">{p.receipt_no}</dd>
          <dt className="text-muted">Date</dt><dd className="text-right">{formatDate(p.paid_at)}</dd>
          <dt className="text-muted">Received from</dt><dd className="text-right">{p.payer_name || '—'}</dd>
          <dt className="text-muted">Learner</dt><dd className="text-right font-medium">{p.student_name}</dd>
          <dt className="text-muted">Admission no. / class</dt><dd className="text-right">{p.admission_no} · {p.class_name}</dd>
          <dt className="text-muted">Method</dt><dd className="text-right">{p.method === 'mpesa' ? 'M-Pesa' : titleCase(p.method)}{p.reference ? ` · ${p.reference}` : ''}</dd>
        </dl>
        <div className="mt-6 rounded-xl bg-brand-50 p-4 text-center">
          <p className="text-xs text-brand-700">Amount received</p>
          <p className="font-display text-3xl font-semibold text-brand-900">{formatMoney(p.amount, s.currency)}</p>
        </div>
        <p className="mt-4 text-center text-sm text-muted">Balance after this payment: <strong className="text-ink">{formatMoney(p.balance_after, s.currency)}</strong></p>
        {p.notes && <p className="mt-3 whitespace-pre-line text-xs text-muted">{p.notes}</p>}
        <footer className="mt-8 flex justify-between text-xs text-muted"><span>Received by {p.received_by}</span><span>Thank you</span></footer>
      </article>
    </div>
  );
}

export function StatementPage() {
  const { id } = useParams();
  const { data, loading, error } = useApi<any>(`/statement/${id}`);
  if (loading) return <Loading />;
  if (error) return <ErrorState message={error} />;
  const st = data.student;
  return (
    <div>
      <div className="no-print mb-4 flex items-center justify-between">
        <button type="button" onClick={() => window.history.back()} className="inline-flex items-center gap-1.5 text-sm text-muted hover:text-ink"><ArrowLeft className="h-4 w-4" /> Back</button>
        <Button icon={<Printer className="h-4 w-4" />} onClick={() => window.print()}>Print statement</Button>
      </div>
      <article className="print-sheet mx-auto max-w-3xl rounded-2xl border border-line bg-white p-8 shadow-card">
        <header className="flex items-start justify-between border-b-2 border-brand-800 pb-4">
          <div>
            <h1 className="font-display text-xl font-semibold text-brand-900">{data.school.name}</h1>
            <p className="text-xs text-muted">{[data.school.address, data.school.phone].filter(Boolean).join(' · ')}</p>
          </div>
          <div className="text-right">
            <p className="text-xs font-bold uppercase tracking-wider text-gold-600">Fee statement</p>
            <p className="text-xs text-muted">{formatDate(new Date())}</p>
          </div>
        </header>
        <div className="mt-4 flex justify-between text-sm">
          <div><p className="font-semibold">{st.first_name} {st.last_name}</p><p className="text-muted">{st.student_id} · {st.class_name}</p></div>
          <div className="text-right"><p className="text-xs text-muted">Balance due</p><p className={`text-xl font-semibold ${Number(st.balance) > 0 ? 'text-rose-700' : 'text-brand-700'}`}>{formatMoney(st.balance, data.currency)}</p></div>
        </div>
        <table className="mt-6 w-full text-sm">
          <thead><tr className="border-b border-line text-left text-[11px] uppercase text-muted"><th className="py-2">Date</th><th>Reference</th><th>Description</th><th className="text-right">Debit</th><th className="text-right">Credit</th><th className="text-right">Balance</th></tr></thead>
          <tbody>
            {data.lines.map((l: any) => (
              <tr key={l.id} className="border-b border-line/70">
                <td className="py-2">{formatDate(l.date)}</td><td className="tabular-nums">{l.reference}</td><td>{l.description}</td>
                <td className="text-right tabular-nums">{Number(l.debit) ? formatMoney(l.debit, data.currency) : ''}</td>
                <td className="text-right tabular-nums">{Number(l.credit) ? formatMoney(l.credit, data.currency) : ''}</td>
                <td className="text-right font-semibold tabular-nums">{formatMoney(l.balance, data.currency)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!data.lines.length && <p className="py-8 text-center text-sm text-muted">No transactions yet.</p>}
      </article>
    </div>
  );
}
