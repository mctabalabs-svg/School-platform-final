import { FormEvent, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CheckCircle2, Clock, ExternalLink, Loader2, NotebookPen, Smartphone, Wallet, XCircle } from 'lucide-react';
import { useAuth } from '../../lib/auth';
import { api, qs } from '../../lib/api';
import { useApi } from '../../lib/useApi';
import { formatDate, formatMoney } from '../../lib/format';
import { Avatar, Badge, Button, Card, CardHeader, EmptyState, Field, Input, LinkButton, Loading, Modal, Notice, PageHeader, Table, Tabs, Td, Textarea, Th, Tr, cx, useToast } from '../../ui';

function useChild() {
  const [params, setParams] = useSearchParams();
  const children = useApi<any>('/portal/children');
  const list = children.data?.children || [];
  const id = params.get('student') || list[0]?.id || '';
  const child = list.find((c: any) => c.id === id);
  const picker =
    list.length > 1 ? (
      <div className="mb-5 flex flex-wrap gap-2">
        {list.map((c: any) => (
          <button key={c.id} type="button" onClick={() => setParams({ student: c.id })} className={cx('flex items-center gap-2 rounded-full border py-1 pl-1 pr-3 text-sm font-medium transition', c.id === id ? 'border-brand-600 bg-brand-700 text-white' : 'border-line bg-white text-ink hover:border-brand-300')}>
            <Avatar name={`${c.first_name} ${c.last_name}`} size={26} /> {c.first_name}
          </button>
        ))}
      </div>
    ) : null;
  return { child, id, picker, loading: children.loading, reload: children.reload };
}

/* ================================================================== */
/* Fees                                                                 */
/* ================================================================== */

export function Fees() {
  const { user, settings } = useAuth();
  const { child, id, picker, loading } = useChild();
  const { data, reload } = useApi<any>(id ? `/statement/${id}` : null);
  const dashboard = useApi<any>('/dashboard');
  const [paying, setPaying] = useState(false);
  const balance = Number(data?.student?.balance || 0);
  if (loading) return <Loading />;
  if (!child) return <Card><EmptyState icon={<Wallet className="h-5 w-5" />} title="No learners linked to your account" /></Card>;
  return (
    <div>
      <PageHeader title="Fees & payments" description="Balances, statements and receipts." />
      {picker}
      <div className="grid gap-6 lg:grid-cols-[360px_1fr]">
        <div className="space-y-6">
          <Card className={cx(balance > 0 ? 'border-gold-200' : 'border-brand-200')}>
            <p className="text-sm text-muted">{child.first_name}’s balance</p>
            <p className={cx('mt-1 font-display text-4xl font-semibold', balance > 0 ? 'text-ink' : 'text-brand-700')}>{formatMoney(Math.max(0, balance), settings.currency)}</p>
            {balance < 0 && <p className="mt-1 text-sm text-brand-700">Credit of {formatMoney(-balance, settings.currency)} carried forward</p>}
            {balance <= 0 && <p className="mt-2 flex items-center gap-1.5 text-sm text-brand-700"><CheckCircle2 className="h-4 w-4" /> Fully paid — thank you!</p>}
            {user?.role === 'parent' && balance > 0 && (
              <Button variant="gold" size="lg" className="mt-5 w-full" icon={<Smartphone className="h-4 w-4" />} onClick={() => setPaying(true)}>Pay with M-Pesa</Button>
            )}
            <LinkButton to={`/app/statements/${id}`} variant="secondary" className="mt-2 w-full">Download statement</LinkButton>
          </Card>
          {(dashboard.data?.payment?.paybill || dashboard.data?.payment?.bank_details) && (
            <Card>
              <CardHeader title="Other ways to pay" />
              {dashboard.data.payment.paybill && <p className="text-sm"><span className="text-muted">Paybill:</span> <strong>{dashboard.data.payment.paybill}</strong></p>}
              {dashboard.data.payment.bank_details && <p className="mt-2 whitespace-pre-line text-sm"><span className="text-muted">Bank:</span> {dashboard.data.payment.bank_details}</p>}
              <p className="mt-3 text-xs text-muted">Use admission number <strong>{child.student_id}</strong> as the account reference. Payments made outside the portal appear here once the bursar receipts them.</p>
            </Card>
          )}
        </div>
        <Card padded={false}>
          <div className="border-b border-line px-5 py-4"><h3 className="text-sm font-semibold">Statement</h3></div>
          {!data ? <Loading /> : !data.lines.length ? <EmptyState title="No invoices or payments yet" /> : (
            <Table>
              <thead><tr><Th>Date</Th><Th>Details</Th><Th align="right">Billed</Th><Th align="right">Paid</Th><Th align="right">Balance</Th></tr></thead>
              <tbody>
                {[...data.lines].reverse().map((l: any) => (
                  <Tr key={l.id}>
                    <Td className="whitespace-nowrap text-muted">{formatDate(l.date)}</Td>
                    <Td>{l.type === 'payment' ? <Link to={`/app/receipts/${l.id}`} className="font-medium text-brand-700 hover:underline">Receipt {l.reference}</Link> : <span className="font-medium">Invoice {l.reference}</span>}<span className="block text-xs text-muted">{l.description}</span></Td>
                    <Td align="right">{Number(l.debit) ? formatMoney(l.debit, data.currency) : ''}</Td>
                    <Td align="right" className="text-brand-700">{Number(l.credit) ? formatMoney(l.credit, data.currency) : ''}</Td>
                    <Td align="right" className="font-semibold">{formatMoney(l.balance, data.currency)}</Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
          )}
        </Card>
      </div>
      {paying && <MpesaModal student={child} balance={balance} onClose={() => setPaying(false)} onPaid={() => void reload()} />}
    </div>
  );
}

function MpesaModal({ student, balance, onClose, onPaid }: { student: any; balance: number; onClose: () => void; onPaid: () => void }) {
  const { user, settings } = useAuth();
  const toast = useToast();
  const [phone, setPhone] = useState(user?.phone || '');
  const [amount, setAmount] = useState(String(Math.ceil(balance)));
  const [stage, setStage] = useState<'form' | 'waiting' | 'done' | 'failed'>('form');
  const [checkout, setCheckout] = useState<{ id: string; simulated: boolean } | null>(null);
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const timer = useRef<number>();

  useEffect(() => () => window.clearInterval(timer.current), []);

  const poll = (id: string) => {
    let tries = 0;
    timer.current = window.setInterval(async () => {
      tries += 1;
      try {
        const { payment } = await api.get(`/payments/mpesa/${id}`);
        if (payment.status === 'COMPLETED') {
          window.clearInterval(timer.current);
          setStage('done');
          onPaid();
        } else if (payment.status === 'FAILED' || payment.status === 'CANCELLED') {
          window.clearInterval(timer.current);
          setError(payment.result_desc || 'The payment was not completed.');
          setStage('failed');
        }
      } catch {
        /* keep polling */
      }
      if (tries > 40) window.clearInterval(timer.current);
    }, 3000);
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setSending(true);
    setError('');
    try {
      const res = await api.post('/payments/mpesa/stk', { student_id: student.id, phone, amount: Number(amount) });
      setCheckout({ id: res.checkout_request_id, simulated: res.simulated });
      setStage('waiting');
      poll(res.checkout_request_id);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSending(false);
    }
  };

  const simulate = async (success: boolean) => {
    if (!checkout) return;
    try {
      await api.post(`/payments/mpesa/${checkout.id}/simulate`, { success });
    } catch (err: any) {
      toast(err.message, 'error');
    }
  };

  return (
    <Modal open onClose={onClose} size="sm" title="Pay with M-Pesa" description={`${student.first_name} ${student.last_name} · ${student.student_id}`}>
      {stage === 'form' && (
        <form onSubmit={submit} className="space-y-4">
          <Field label="M-Pesa phone number" hint="You’ll get a prompt on this phone to enter your M-Pesa PIN."><Input type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="0712 345 678" required /></Field>
          <Field label={`Amount (${settings.currency})`}><Input type="number" min={1} value={amount} onChange={(e) => setAmount(e.target.value)} required /></Field>
          <div className="flex gap-2">
            {[0.25, 0.5, 1].map((f) => (
              <button key={f} type="button" onClick={() => setAmount(String(Math.ceil(balance * f)))} className="flex-1 rounded-lg border border-line py-1.5 text-xs font-medium hover:border-brand-300">{f === 1 ? 'Full balance' : `${f * 100}%`}</button>
            ))}
          </div>
          {error && <Notice tone="error">{error}</Notice>}
          <Button type="submit" variant="gold" size="lg" className="w-full" loading={sending}>Send payment prompt</Button>
        </form>
      )}
      {stage === 'waiting' && (
        <div className="py-4 text-center">
          <Loader2 className="mx-auto h-10 w-10 animate-spin text-brand-500" />
          <h3 className="mt-4 font-semibold text-ink">Check your phone</h3>
          <p className="mt-1 text-sm text-muted">Enter your M-Pesa PIN to pay {formatMoney(amount, settings.currency)}. This page updates automatically.</p>
          {checkout?.simulated && (
            <div className="mt-6 rounded-xl border border-dashed border-gold-300 bg-gold-50 p-3 text-left">
              <p className="text-xs font-semibold text-gold-600">Test mode — M-Pesa is not connected</p>
              <p className="mt-0.5 text-xs text-gold-600">No real prompt was sent. Simulate the outcome:</p>
              <div className="mt-2 flex gap-2">
                <Button size="sm" onClick={() => simulate(true)}>Complete payment</Button>
                <Button size="sm" variant="secondary" onClick={() => simulate(false)}>Cancel payment</Button>
              </div>
            </div>
          )}
        </div>
      )}
      {stage === 'done' && (
        <div className="py-4 text-center">
          <CheckCircle2 className="mx-auto h-12 w-12 text-brand-500" />
          <h3 className="mt-4 font-semibold text-ink">Payment received</h3>
          <p className="mt-1 text-sm text-muted">A receipt has been issued and the balance updated.</p>
          <Button className="mt-6" onClick={onClose}>Done</Button>
        </div>
      )}
      {stage === 'failed' && (
        <div className="py-4 text-center">
          <XCircle className="mx-auto h-12 w-12 text-rose-500" />
          <h3 className="mt-4 font-semibold text-ink">Payment not completed</h3>
          <p className="mt-1 text-sm text-muted">{error}</p>
          <Button className="mt-6" variant="secondary" onClick={() => { setStage('form'); setError(''); }}>Try again</Button>
        </div>
      )}
    </Modal>
  );
}

/* ================================================================== */
/* Homework                                                             */
/* ================================================================== */

export function Homework() {
  const { user } = useAuth();
  const { id, picker, loading: childLoading } = useChild();
  const { data, loading, reload } = useApi<any>(id ? `/assignments${qs({ student_id: id })}` : null);
  const [tab, setTab] = useState<'due' | 'done'>('due');
  const [submitting, setSubmitting] = useState<any>(null);
  const isStudent = user?.role === 'student';
  const list = (data?.assignments || []).filter((a: any) => (tab === 'due' ? !a.submission_id && a.raw_score === null : a.submission_id || a.raw_score !== null));
  return (
    <div>
      <PageHeader title="Homework" description={isStudent ? 'Your assignments, deadlines and feedback.' : 'Assignments, deadlines and teacher feedback.'} />
      {picker}
      <Tabs tabs={[{ id: 'due', label: 'To do', count: (data?.assignments || []).filter((a: any) => !a.submission_id && a.raw_score === null).length }, { id: 'done', label: 'Submitted & marked' }]} value={tab} onChange={setTab} />
      {childLoading || (loading && !data) ? <Loading /> : !list.length ? (
        <Card><EmptyState icon={<NotebookPen className="h-5 w-5" />} title={tab === 'due' ? 'Nothing due — well done!' : 'Nothing submitted yet'} /></Card>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {list.map((a: any) => {
            const overdue = a.due_date && new Date(a.due_date) < new Date(new Date().toDateString()) && !a.submission_id;
            return (
              <Card key={a.id}>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wide text-brand-600">{a.subject_name}</p>
                    <h3 className="mt-1 font-semibold text-ink">{a.title}</h3>
                  </div>
                  {a.raw_score !== null ? <Badge tone="green">{Number(a.raw_score)}/{Number(a.max_score)}</Badge> : a.submission_id ? <Badge tone="blue">Submitted</Badge> : overdue ? <Badge tone="red">Overdue</Badge> : <Badge tone="gold">Due</Badge>}
                </div>
                {a.due_date && <p className="mt-2 flex items-center gap-1.5 text-xs text-muted"><Clock className="h-3.5 w-3.5" /> Due {formatDate(a.due_date, { weekday: 'short', day: 'numeric', month: 'short' })}</p>}
                {a.instructions && <p className="mt-3 text-sm text-muted">{a.instructions}</p>}
                {a.teacher_comment && <Notice tone="success" className="mt-3">Teacher: {a.teacher_comment}</Notice>}
                {a.submission_text && <p className="mt-3 line-clamp-3 rounded-lg bg-paper p-3 text-xs text-ink">{a.submission_text}</p>}
                {a.external_link && <a href={a.external_link} target="_blank" rel="noreferrer noopener" className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-brand-700">Linked work <ExternalLink className="h-3 w-3" /></a>}
                {isStudent && a.raw_score === null && (
                  <Button size="sm" className="mt-4" variant={a.submission_id ? 'secondary' : 'primary'} onClick={() => setSubmitting(a)}>{a.submission_id ? 'Update submission' : 'Submit work'}</Button>
                )}
              </Card>
            );
          })}
        </div>
      )}
      {submitting && <SubmitModal assignment={submitting} onClose={() => setSubmitting(null)} onDone={reload} />}
    </div>
  );
}

function SubmitModal({ assignment, onClose, onDone }: { assignment: any; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [text, setText] = useState(assignment.submission_text || '');
  const [link, setLink] = useState(assignment.external_link || '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      await api.post(`/assignments/${assignment.id}/submit`, { submission_text: text, external_link: link });
      toast('Work submitted');
      onDone();
      onClose();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };
  return (
    <Modal open onClose={onClose} title={assignment.title} description={assignment.subject_name} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" form="submit-form" loading={saving}>Submit</Button></>}>
      <form id="submit-form" onSubmit={submit} className="space-y-4">
        <Field label="Your answer"><Textarea value={text} onChange={(e) => setText(e.target.value)} className="min-h-[180px]" /></Field>
        <Field label="Link to your work (optional)" hint="Google Drive, OneDrive, a video or document link."><Input type="url" value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://" /></Field>
        {error && <Notice tone="error">{error}</Notice>}
      </form>
    </Modal>
  );
}

