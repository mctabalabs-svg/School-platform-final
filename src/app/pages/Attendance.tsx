import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CheckCheck, ClipboardCheck, Save } from 'lucide-react';
import { can, useAuth } from '../../lib/auth';
import { api, qs } from '../../lib/api';
import { useApi } from '../../lib/useApi';
import { formatDate, fullName, todayIso } from '../../lib/format';
import { Avatar, BarChart, Badge, Button, Card, CardHeader, EmptyState, Input, Loading, Notice, PageHeader, Progress, Select, Table, Tabs, Td, Th, Tr, cx, useToast } from '../../ui';

type Status = 'present' | 'late' | 'absent' | 'excused';
const STATUSES: Array<{ id: Status; label: string; short: string; active: string }> = [
  { id: 'present', label: 'Present', short: 'P', active: 'bg-brand-600 text-white border-brand-600' },
  { id: 'late', label: 'Late', short: 'L', active: 'bg-gold-400 text-brand-900 border-gold-400' },
  { id: 'absent', label: 'Absent', short: 'A', active: 'bg-rose-600 text-white border-rose-600' },
  { id: 'excused', label: 'Excused', short: 'E', active: 'bg-sky-600 text-white border-sky-600' },
];

export default function Attendance() {
  const { user } = useAuth();
  const [tab, setTab] = useState<'register' | 'overview'>('register');
  const leadership = can(user, 'leadership');
  return (
    <div>
      <PageHeader title="Attendance" description="Daily class registers and school-wide attendance." />
      {user?.role === 'board' ? (
        <Overview />
      ) : (
        <>
          {leadership && <Tabs tabs={[{ id: 'register', label: 'Take a register' }, { id: 'overview', label: 'School overview' }]} value={tab} onChange={setTab} />}
          {tab === 'register' ? <Register /> : <Overview />}
        </>
      )}
    </div>
  );
}

function Register() {
  const { user } = useAuth();
  const toast = useToast();
  const [params] = useSearchParams();
  const classes = useApi<any>(`/classes${user?.role === 'teacher' ? '?mine=true' : ''}`);
  const [classId, setClassId] = useState(params.get('class') || '');
  const [date, setDate] = useState(todayIso());
  const [marks, setMarks] = useState<Record<string, { status: Status | null; remarks: string }>>({});
  const [saving, setSaving] = useState(false);
  const { data, loading, error } = useApi<any>(classId ? `/attendance/register${qs({ class_id: classId, date })}` : null);

  useEffect(() => {
    if (!classId && classes.data?.classes?.length) setClassId(classes.data.classes[0].id);
  }, [classes.data, classId]);
  useEffect(() => {
    if (!data) return;
    setMarks(Object.fromEntries(data.students.map((s: any) => [s.id, { status: s.status, remarks: s.remarks || '' }])));
  }, [data]);

  const counts = useMemo(() => {
    const c = { present: 0, late: 0, absent: 0, excused: 0, unmarked: 0 };
    for (const m of Object.values(marks)) {
      if (m.status) c[m.status] += 1;
      else c.unmarked += 1;
    }
    return c;
  }, [marks]);

  const setStatus = (id: string, status: Status) => setMarks((m) => ({ ...m, [id]: { ...m[id], status } }));
  const markAll = () => setMarks((m) => Object.fromEntries(Object.entries(m).map(([id, v]) => [id, { ...v, status: v.status || 'present' }])));

  const save = async () => {
    setSaving(true);
    try {
      const records = Object.entries(marks).filter(([, v]) => v.status).map(([student_id, v]) => ({ student_id, status: v.status, remarks: v.remarks || undefined }));
      await api.post('/attendance', { class_id: classId, date, records });
      toast(`Register saved — ${counts.present + counts.late} present, ${counts.absent} absent`);
    } catch (err: any) {
      toast(err.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  if (classes.data && !classes.data.classes.length) {
    return <Card><EmptyState icon={<ClipboardCheck className="h-5 w-5" />} title="No classes to take attendance for" description="You need to be a class teacher or teach a subject in a class." /></Card>;
  }

  return (
    <>
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <Select value={classId} onChange={(e) => setClassId(e.target.value)} className="max-w-xs" aria-label="Class">
          {classes.data?.classes.map((c: any) => <option key={c.id} value={c.id}>{c.title}</option>)}
        </Select>
        <Input type="date" value={date} max={todayIso()} onChange={(e) => setDate(e.target.value)} className="max-w-[180px]" aria-label="Date" />
        <div className="ml-auto flex gap-2">
          <Button variant="secondary" icon={<CheckCheck className="h-4 w-4" />} onClick={markAll} disabled={!data?.students?.length}>Mark rest present</Button>
          <Button icon={<Save className="h-4 w-4" />} onClick={save} loading={saving} disabled={!data?.students?.length || counts.unmarked === data?.students?.length}>Save register</Button>
        </div>
      </div>
      {data?.submitted && <Notice tone="success" className="mb-4">This register was already submitted for {formatDate(date)}. Saving again updates it.</Notice>}
      {data && (
        <div className="mb-4 flex flex-wrap gap-2 text-xs">
          <Badge tone="green">{counts.present} present</Badge>
          <Badge tone="gold">{counts.late} late</Badge>
          <Badge tone="red">{counts.absent} absent</Badge>
          <Badge tone="blue">{counts.excused} excused</Badge>
          {counts.unmarked > 0 && <Badge>{counts.unmarked} not marked</Badge>}
        </div>
      )}
      <Card padded={false}>
        {loading && !data ? <Loading /> : error ? <div className="p-5"><Notice tone="error">{error}</Notice></div> : !data?.students?.length ? <EmptyState title="No learners in this class" /> : (
          <ul className="divide-y divide-line">
            {data.students.map((s: any, i: number) => {
              const m = marks[s.id] || { status: null, remarks: '' };
              return (
                <li key={s.id} className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center">
                  <div className="flex min-w-0 flex-1 items-center gap-3">
                    <span className="w-6 text-right text-xs tabular-nums text-muted">{i + 1}</span>
                    <Avatar name={fullName(s)} src={s.avatar_url} size={32} />
                    <div className="min-w-0">
                      <Link to={`/app/students/${s.id}`} className="block truncate text-sm font-medium text-ink hover:text-brand-700">{fullName(s)}</Link>
                      <span className="text-xs text-muted">{s.student_id}</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 pl-9 sm:pl-0">
                    <div className="flex gap-1" role="radiogroup" aria-label={`Attendance for ${fullName(s)}`}>
                      {STATUSES.map((st) => (
                        <button
                          key={st.id}
                          type="button"
                          role="radio"
                          aria-checked={m.status === st.id}
                          title={st.label}
                          onClick={() => setStatus(s.id, st.id)}
                          className={cx('h-9 min-w-9 rounded-lg border px-2.5 text-xs font-bold transition', m.status === st.id ? st.active : 'border-line bg-white text-muted hover:border-brand-300')}
                        >
                          <span className="sm:hidden">{st.short}</span>
                          <span className="hidden sm:inline">{st.label}</span>
                        </button>
                      ))}
                    </div>
                    {(m.status === 'absent' || m.status === 'late' || m.status === 'excused') && (
                      <Input value={m.remarks} onChange={(e) => setMarks((all) => ({ ...all, [s.id]: { ...m, remarks: e.target.value } }))} placeholder="Reason" className="h-9 w-36 text-xs" aria-label="Reason" />
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </>
  );
}

function Overview() {
  const [date, setDate] = useState(todayIso());
  const { data, loading } = useApi<any>(`/attendance/summary${qs({ date })}`);
  const totals = useMemo(() => {
    const t = { enrolled: 0, marked: 0, attended: 0, done: 0 };
    for (const c of data?.classes || []) {
      t.enrolled += Number(c.enrolled);
      t.marked += Number(c.marked);
      t.attended += Number(c.present) + Number(c.late);
      if (Number(c.marked) > 0) t.done += 1;
    }
    return t;
  }, [data]);
  return (
    <div className="space-y-6">
      <Input type="date" value={date} max={todayIso()} onChange={(e) => setDate(e.target.value)} className="max-w-[180px]" aria-label="Date" />
      {loading && !data ? <Loading /> : data && (
        <>
          <div className="grid gap-4 sm:grid-cols-3">
            <Card><p className="text-xs text-muted">Registers taken</p><p className="mt-1 text-2xl font-semibold">{totals.done} / {data.classes.length}</p><Progress value={(totals.done / Math.max(1, data.classes.length)) * 100} className="mt-3" /></Card>
            <Card><p className="text-xs text-muted">Attendance rate</p><p className="mt-1 text-2xl font-semibold">{totals.marked ? `${Math.round((totals.attended / totals.marked) * 1000) / 10}%` : '—'}</p><p className="mt-1 text-xs text-muted">{totals.attended} of {totals.marked} marked learners</p></Card>
            <Card><p className="text-xs text-muted">Absent</p><p className="mt-1 text-2xl font-semibold text-rose-700">{data.classes.reduce((s: number, c: any) => s + Number(c.absent), 0)}</p><p className="mt-1 text-xs text-muted">learners on {formatDate(date)}</p></Card>
          </div>
          <Card>
            <CardHeader title="Daily attendance rate" description="Last 30 days" />
            <BarChart label="Attendance rate by day" data={data.trend.map((d: any) => ({ label: formatDate(d.date, { day: 'numeric', month: 'short' }), value: Number(d.marked) ? Math.round((Number(d.attended) / Number(d.marked)) * 1000) / 10 : 0 }))} format={(v) => `${v}%`} max={100} />
          </Card>
          <Card padded={false}>
            <Table>
              <thead><tr><Th>Class</Th><Th>Class teacher</Th><Th>Register</Th><Th align="right">Present</Th><Th align="right">Late</Th><Th align="right">Absent</Th><Th align="right">Rate</Th></tr></thead>
              <tbody>
                {data.classes.map((c: any) => {
                  const marked = Number(c.marked);
                  return (
                    <Tr key={c.id}>
                      <Td className="font-medium"><Link to={`/app/attendance?class=${c.id}`} className="hover:text-brand-700">{c.title}</Link></Td>
                      <Td className="text-muted">{c.class_teacher_name || '—'}</Td>
                      <Td>{marked ? <Badge tone="green">Done · {marked}/{c.enrolled}</Badge> : <Badge tone="gold">Not taken</Badge>}</Td>
                      <Td align="right">{c.present}</Td>
                      <Td align="right">{c.late}</Td>
                      <Td align="right" className={Number(c.absent) ? 'font-semibold text-rose-700' : ''}>{c.absent}</Td>
                      <Td align="right">{marked ? `${Math.round(((Number(c.present) + Number(c.late)) / marked) * 100)}%` : '—'}</Td>
                    </Tr>
                  );
                })}
              </tbody>
            </Table>
          </Card>
        </>
      )}
    </div>
  );
}
