import { FormEvent, useMemo, useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, Megaphone, MessageSquare, Pin, Plus, Send, Trash2 } from 'lucide-react';
import { can, useAuth, canDo } from '../../lib/auth';
import { api } from '../../lib/api';
import { useApi } from '../../lib/useApi';
import { formatDate, formatDateTime, timeAgo, titleCase } from '../../lib/format';
import { Badge, Button, Card, CardHeader, Checkbox, EmptyState, Field, Input, Loading, Modal, Notice, PageHeader, Select, Table, Td, Textarea, Th, Tr, cx, useConfirm, useToast } from '../../ui';

/* ================================================================== */
/* Announcements                                                        */
/* ================================================================== */

const AUDIENCE_LABEL: Record<string, string> = { all: 'Everyone', staff: 'Staff', parents: 'Parents', students: 'Students' };

export function Announcements() {
  const { user } = useAuth();
  const toast = useToast();
  const confirm = useConfirm();
  const canPost = canDo(user, 'leadership', 'communications');
  const { data, loading, reload } = useApi<any>('/announcements');
  const [composing, setComposing] = useState(false);
  return (
    <div>
      <PageHeader title="Announcements" description="News and notices from the school." actions={canPost && <Button icon={<Plus className="h-4 w-4" />} onClick={() => setComposing(true)}>New announcement</Button>} />
      {loading && !data ? <Loading /> : !data.announcements.length ? (
        <Card><EmptyState icon={<Megaphone className="h-5 w-5" />} title="No announcements yet" description={canPost ? 'Share news with staff, parents or learners.' : undefined} /></Card>
      ) : (
        <div className="mx-auto max-w-3xl space-y-4">
          {data.announcements.map((a: any) => (
            <Card key={a.id} className={cx(a.priority === 'urgent' && 'border-rose-200', a.is_pinned && 'ring-1 ring-gold-200')}>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    {a.is_pinned && <Pin className="h-3.5 w-3.5 text-gold-500" />}
                    <h2 className="font-semibold text-ink">{a.title}</h2>
                    {a.priority !== 'normal' && <Badge tone={a.priority === 'urgent' ? 'red' : 'gold'}>{titleCase(a.priority)}</Badge>}
                    {canPost && <Badge>{AUDIENCE_LABEL[a.audience]}</Badge>}
                  </div>
                  <p className="mt-1 text-xs text-muted">{a.author} · {timeAgo(a.published_at)}{a.expires_at ? ` · until ${formatDate(a.expires_at)}` : ''}</p>
                </div>
                {canPost && (
                  <div className="flex shrink-0 gap-1">
                    <Button size="sm" variant="ghost" aria-label={a.is_pinned ? 'Unpin' : 'Pin'} icon={<Pin className="h-3.5 w-3.5" />} onClick={async () => { await api.patch(`/announcements/${a.id}`, { is_pinned: !a.is_pinned }); void reload(); }} />
                    <Button size="sm" variant="ghost" aria-label="Delete" icon={<Trash2 className="h-3.5 w-3.5" />} onClick={async () => {
                      if ((await confirm({ title: 'Delete this announcement?', danger: true, confirmLabel: 'Delete' })) === false) return;
                      await api.del(`/announcements/${a.id}`);
                      toast('Announcement deleted');
                      void reload();
                    }} />
                  </div>
                )}
              </div>
              <p className="mt-3 whitespace-pre-line text-sm leading-relaxed text-ink/90">{a.body}</p>
            </Card>
          ))}
        </div>
      )}
      {composing && <ComposeAnnouncement onClose={() => setComposing(false)} onDone={reload} />}
    </div>
  );
}

function ComposeAnnouncement({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [form, setForm] = useState({ title: '', body: '', audience: 'all', priority: 'normal', is_pinned: false, expires_at: '', send_sms: false });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      await api.post('/announcements', { ...form, expires_at: form.expires_at || undefined });
      toast('Announcement published');
      onDone();
      onClose();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };
  return (
    <Modal open onClose={onClose} size="lg" title="New announcement" footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" form="ann-form" loading={saving} icon={<Send className="h-4 w-4" />}>Publish</Button></>}>
      <form id="ann-form" onSubmit={submit} className="space-y-4">
        <Field label="Title" required><Input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} required /></Field>
        <Field label="Message" required><Textarea value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} required className="min-h-[160px]" /></Field>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Audience"><Select value={form.audience} onChange={(e) => setForm({ ...form, audience: e.target.value })}>{Object.entries(AUDIENCE_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select></Field>
          <Field label="Priority"><Select value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })}><option value="normal">Normal</option><option value="important">Important</option><option value="urgent">Urgent</option></Select></Field>
          <Field label="Show until"><Input type="date" value={form.expires_at} onChange={(e) => setForm({ ...form, expires_at: e.target.value })} /></Field>
        </div>
        <Checkbox label="Pin to the top" checked={form.is_pinned} onChange={(v) => setForm({ ...form, is_pinned: v })} />
        {(form.audience === 'all' || form.audience === 'parents') && <Checkbox label="Also send to parents by SMS" description="Uses the title and message, trimmed to 3 SMS pages." checked={form.send_sms} onChange={(v) => setForm({ ...form, send_sms: v })} />}
        {error && <Notice tone="error">{error}</Notice>}
      </form>
    </Modal>
  );
}

/* ================================================================== */
/* Messages                                                             */
/* ================================================================== */

export function Messages() {
  const { user } = useAuth();
  const toast = useToast();
  const { data, loading, reload } = useApi<any>('/messages');
  const classes = useApi<any>('/classes');
  const [form, setForm] = useState({ channel: 'sms', audience: 'parents', class_id: '', subject: '', body: '' });
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const pages = Math.max(1, Math.ceil(form.body.length / 160));
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setSending(true);
    setError('');
    try {
      const res = await api.post('/messages', { ...form, class_id: form.class_id || undefined });
      toast(res.configured ? `${res.delivered} of ${res.recipients} messages sent` : `${res.recipients} messages queued`, res.configured ? 'success' : 'info');
      setForm({ ...form, body: '', subject: '' });
      void reload();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSending(false);
    }
  };
  return (
    <div>
      <PageHeader title="SMS & email" description="Reach parents and staff directly on their phones." />
      {data && !data.sms_configured && (
        <Notice tone="warning" className="mb-5">SMS delivery isn’t connected yet. Messages are saved to the outbox and will show as queued. Add Africa’s Talking credentials (AT_USERNAME, AT_API_KEY) on the server to send them.</Notice>
      )}
      <div className="grid gap-6 xl:grid-cols-[420px_1fr]">
        <Card className="h-fit">
          <CardHeader title="New message" />
          <form onSubmit={submit} className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <Field label="Channel"><Select value={form.channel} onChange={(e) => setForm({ ...form, channel: e.target.value })}><option value="sms">SMS</option><option value="email">Email</option></Select></Field>
              <Field label="Send to">
                <Select value={form.audience} onChange={(e) => setForm({ ...form, audience: e.target.value })}>
                  <option value="parents">All parents</option>
                  <option value="class_parents">Parents of a class</option>
                  {can(user, 'finance') && <option value="fee_defaulters">Parents with balances</option>}
                  <option value="staff">All staff</option>
                </Select>
              </Field>
            </div>
            {form.audience === 'class_parents' && <Field label="Class"><Select value={form.class_id} onChange={(e) => setForm({ ...form, class_id: e.target.value })} required><option value="">Choose a class</option>{classes.data?.classes.map((c: any) => <option key={c.id} value={c.id}>{c.title}</option>)}</Select></Field>}
            {form.channel === 'email' && <Field label="Subject"><Input value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })} /></Field>}
            <Field label="Message" hint={form.channel === 'sms' ? `${form.body.length} characters · ${pages} SMS page${pages > 1 ? 's' : ''} per recipient` : undefined}>
              <Textarea value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} required maxLength={1600} className="min-h-[140px]" />
            </Field>
            {error && <Notice tone="error">{error}</Notice>}
            <Button type="submit" className="w-full" loading={sending} icon={<Send className="h-4 w-4" />}>Send message</Button>
          </form>
        </Card>
        <Card padded={false}>
          <div className="border-b border-line px-5 py-4"><h3 className="text-sm font-semibold">Sent messages</h3></div>
          {loading && !data ? <Loading /> : !data.batches.length ? <EmptyState icon={<MessageSquare className="h-5 w-5" />} title="No messages sent yet" /> : (
            <Table>
              <thead><tr><Th>Message</Th><Th>Channel</Th><Th align="right">Recipients</Th><Th>Delivery</Th><Th>Sent</Th></tr></thead>
              <tbody>
                {data.batches.map((b: any) => (
                  <Tr key={b.batch_id}>
                    <Td className="max-w-sm"><span className="line-clamp-2 text-sm">{b.subject ? <strong>{b.subject}: </strong> : null}{b.body}</span><span className="text-xs text-muted">by {b.created_by}</span></Td>
                    <Td><Badge>{b.channel.toUpperCase()}</Badge></Td>
                    <Td align="right">{b.recipients}</Td>
                    <Td>
                      <div className="flex flex-wrap gap-1">
                        {Number(b.sent) > 0 && <Badge tone="green">{b.sent} sent</Badge>}
                        {Number(b.queued) > 0 && <Badge tone="gold">{b.queued} queued</Badge>}
                        {Number(b.failed) > 0 && <Badge tone="red">{b.failed} failed</Badge>}
                      </div>
                    </Td>
                    <Td className="whitespace-nowrap text-muted">{formatDateTime(b.created_at)}</Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
          )}
        </Card>
      </div>
    </div>
  );
}

/* ================================================================== */
/* Calendar                                                             */
/* ================================================================== */

const CATEGORY_STYLE: Record<string, string> = {
  academic: 'bg-brand-100 text-brand-800',
  exam: 'bg-rose-100 text-rose-800',
  holiday: 'bg-gold-100 text-gold-600',
  meeting: 'bg-sky-100 text-sky-800',
  sports: 'bg-violet-100 text-violet-800',
  cultural: 'bg-orange-100 text-orange-800',
  other: 'bg-slate-100 text-slate-700',
};

export function Calendar() {
  const { user } = useAuth();
  const canEdit = canDo(user, 'leadership', 'events');
  const toast = useToast();
  const confirm = useConfirm();
  const { data, loading, reload } = useApi<any>('/events?limit=500');
  const [month, setMonth] = useState(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1); });
  const [editing, setEditing] = useState<any>(null);

  const cells = useMemo(() => {
    const start = new Date(month);
    start.setDate(1 - ((month.getDay() + 6) % 7));
    return Array.from({ length: 42 }, (_, i) => { const d = new Date(start); d.setDate(start.getDate() + i); return d; });
  }, [month]);

  const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const eventsOn = (d: Date) => {
    const day = iso(d);
    return (data?.items || []).filter((e: any) => String(e.start_date).slice(0, 10) <= day && String(e.end_date || e.start_date).slice(0, 10) >= day);
  };
  const upcoming = (data?.items || []).filter((e: any) => String(e.end_date || e.start_date).slice(0, 10) >= iso(new Date())).slice(0, 10);

  return (
    <div>
      <PageHeader title="School calendar" description="Term dates, exams, holidays and events." actions={canEdit && <Button icon={<Plus className="h-4 w-4" />} onClick={() => setEditing({ start_date: iso(new Date()) })}>Add event</Button>} />
      <div className="grid gap-6 xl:grid-cols-[1fr_320px]">
        <Card padded={false}>
          <div className="flex items-center justify-between border-b border-line px-5 py-3">
            <h2 className="font-display text-lg font-semibold">{month.toLocaleDateString('en-KE', { month: 'long', year: 'numeric' })}</h2>
            <div className="flex gap-1">
              <Button size="sm" variant="ghost" aria-label="Previous month" icon={<ChevronLeft className="h-4 w-4" />} onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))} />
              <Button size="sm" variant="secondary" onClick={() => { const d = new Date(); setMonth(new Date(d.getFullYear(), d.getMonth(), 1)); }}>Today</Button>
              <Button size="sm" variant="ghost" aria-label="Next month" icon={<ChevronRight className="h-4 w-4" />} onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))} />
            </div>
          </div>
          {loading && !data ? <Loading /> : (
            <div className="grid grid-cols-7">
              {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => <div key={d} className="border-b border-line px-2 py-2 text-center text-[11px] font-semibold uppercase text-muted">{d}</div>)}
              {cells.map((d, i) => {
                const inMonth = d.getMonth() === month.getMonth();
                const isToday = iso(d) === iso(new Date());
                const events = eventsOn(d);
                return (
                  <div key={i} className={cx('min-h-[92px] border-b border-r border-line p-1.5 text-xs', !inMonth && 'bg-slate-50/60', i % 7 === 6 && 'border-r-0')}>
                    <span className={cx('mb-1 inline-flex h-6 w-6 items-center justify-center rounded-full text-xs', isToday ? 'bg-brand-700 font-bold text-white' : inMonth ? 'text-ink' : 'text-slate-400')}>{d.getDate()}</span>
                    <div className="space-y-0.5">
                      {events.slice(0, 3).map((e: any) => (
                        <button key={e.id} type="button" onClick={() => setEditing(e)} className={cx('block w-full truncate rounded px-1.5 py-0.5 text-left text-[11px] font-medium', CATEGORY_STYLE[e.category])} title={e.title}>{e.title}</button>
                      ))}
                      {events.length > 3 && <span className="px-1.5 text-[10px] text-muted">+{events.length - 3} more</span>}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Card>
        <Card className="h-fit">
          <CardHeader title="Upcoming" />
          {!upcoming.length ? <EmptyState icon={<CalendarDays className="h-5 w-5" />} title="Nothing scheduled" /> : (
            <ul className="space-y-3">
              {upcoming.map((e: any) => (
                <li key={e.id}>
                  <button type="button" onClick={() => setEditing(e)} className="w-full text-left">
                    <p className="text-sm font-medium text-ink">{e.title}</p>
                    <p className="text-xs text-muted">{formatDate(e.start_date)}{e.end_date && e.end_date !== e.start_date ? ` – ${formatDate(e.end_date)}` : ''}{e.location ? ` · ${e.location}` : ''}</p>
                    <span className={cx('mt-1 inline-block rounded px-1.5 py-0.5 text-[10px] font-semibold', CATEGORY_STYLE[e.category])}>{titleCase(e.category)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
      {editing && (
        <EventModal
          event={editing}
          canEdit={canEdit}
          onClose={() => setEditing(null)}
          onDelete={async () => {
            if ((await confirm({ title: 'Delete this event?', danger: true, confirmLabel: 'Delete' })) === false) return;
            await api.del(`/events/${editing.id}`);
            toast('Event deleted');
            setEditing(null);
            void reload();
          }}
          onDone={reload}
        />
      )}
    </div>
  );
}

function EventModal({ event, canEdit, onClose, onDone, onDelete }: { event: any; canEdit: boolean; onClose: () => void; onDone: () => void; onDelete: () => void }) {
  const toast = useToast();
  const [form, setForm] = useState({
    title: event.title || '',
    description: event.description || '',
    category: event.category || 'academic',
    start_date: event.start_date ? String(event.start_date).slice(0, 10) : '',
    end_date: event.end_date ? String(event.end_date).slice(0, 10) : '',
    location: event.location || '',
    audience: event.audience || 'all',
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  if (!canEdit) {
    return (
      <Modal open onClose={onClose} size="sm" title={event.title} description={`${formatDate(event.start_date)}${event.end_date ? ` – ${formatDate(event.end_date)}` : ''}`}>
        <div className="space-y-2 text-sm">
          <span className={cx('inline-block rounded px-2 py-0.5 text-xs font-semibold', CATEGORY_STYLE[event.category])}>{titleCase(event.category)}</span>
          {event.location && <p className="text-muted">Location: {event.location}</p>}
          {event.description && <p className="whitespace-pre-line">{event.description}</p>}
        </div>
      </Modal>
    );
  }
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const payload = { ...form, end_date: form.end_date || null };
      if (event.id) await api.patch(`/events/${event.id}`, payload);
      else await api.post('/events', payload);
      toast('Event saved');
      onDone();
      onClose();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };
  return (
    <Modal open onClose={onClose} title={event.id ? 'Edit event' : 'Add event'} footer={<>{event.id && <Button variant="ghost" className="mr-auto text-rose-700" onClick={onDelete}>Delete</Button>}<Button variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" form="event-form" loading={saving}>Save</Button></>}>
      <form id="event-form" onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
        <Field label="Title" required className="sm:col-span-2"><Input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} required /></Field>
        <Field label="Starts" required><Input type="date" value={form.start_date} onChange={(e) => setForm({ ...form, start_date: e.target.value })} required /></Field>
        <Field label="Ends"><Input type="date" value={form.end_date} min={form.start_date} onChange={(e) => setForm({ ...form, end_date: e.target.value })} /></Field>
        <Field label="Category"><Select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>{Object.keys(CATEGORY_STYLE).map((c) => <option key={c} value={c}>{titleCase(c)}</option>)}</Select></Field>
        <Field label="Visible to"><Select value={form.audience} onChange={(e) => setForm({ ...form, audience: e.target.value })}>{Object.entries(AUDIENCE_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select></Field>
        <Field label="Location" className="sm:col-span-2"><Input value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} /></Field>
        <Field label="Details" className="sm:col-span-2"><Textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></Field>
        {error && <Notice tone="error" className="sm:col-span-2">{error}</Notice>}
      </form>
    </Modal>
  );
}
