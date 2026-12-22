import { FormEvent, useEffect, useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, BookOpen, Clock, Layers, Pencil, Plus, Printer, School, Trash2, Users } from 'lucide-react';
import { can, useAuth, canDo, hasCap } from '../../lib/auth';
import { api, qs } from '../../lib/api';
import { useApi } from '../../lib/useApi';
import { DAYS, fullName } from '../../lib/format';
import {
  Avatar,
  Badge,
  Button,
  Card,
  CardHeader,
  Checkbox,
  EmptyState,
  ErrorState,
  Field,
  Input,
  LinkButton,
  Loading,
  Modal,
  Notice,
  PageHeader,
  Progress,
  Select,
  Table,
  Tabs,
  Td,
  Th,
  Tr,
  cx,
  useConfirm,
  useToast,
} from '../../ui';

/* ================================================================== */
/* Classes & subjects                                                   */
/* ================================================================== */

export function Classes() {
  const { user } = useAuth();
  // Director of Studies and Deputy – Academics work across every class.
  const isTeacher = user?.role === 'teacher' && !hasCap(user, 'academics');
  const canManage = canDo(user, 'leadership', 'academics');
  const [tab, setTab] = useState<'classes' | 'subjects'>('classes');
  const { data, loading, error, reload } = useApi<any>(`/classes${isTeacher ? '?mine=true' : ''}`);
  const [adding, setAdding] = useState(false);
  const [bulk, setBulk] = useState(false);

  const byGrade = useMemo(() => {
    const map = new Map<string, any[]>();
    for (const c of data?.classes || []) map.set(c.grade, [...(map.get(c.grade) || []), c]);
    return [...map.entries()];
  }, [data]);

  return (
    <div>
      <PageHeader
        title={isTeacher ? 'My classes' : 'Classes & subjects'}
        description={isTeacher ? 'Classes you lead or teach.' : 'Your grades, streams, class teachers and subject allocations.'}
        actions={
          canManage &&
          tab === 'classes' && (
            <>
              <Button variant="secondary" icon={<Layers className="h-4 w-4" />} onClick={() => setBulk(true)}>Create several</Button>
              <Button icon={<Plus className="h-4 w-4" />} onClick={() => setAdding(true)}>Add class</Button>
            </>
          )
        }
      />
      {!isTeacher && <Tabs tabs={[{ id: 'classes', label: 'Classes', count: data?.classes?.length }, { id: 'subjects', label: 'Subjects' }]} value={tab} onChange={setTab} />}
      {tab === 'subjects' ? (
        <Subjects canManage={canManage} />
      ) : loading && !data ? (
        <Loading />
      ) : error ? (
        <ErrorState message={error} onRetry={reload} />
      ) : !data.classes.length ? (
        <Card>
          <EmptyState
            icon={<School className="h-5 w-5" />}
            title="No classes yet"
            description={canManage ? 'Create your grades and streams — e.g. Grade 1 Red, Grade 1 Blue — in one step.' : 'You have not been assigned to any classes yet.'}
            action={canManage ? <Button onClick={() => setBulk(true)}>Create classes</Button> : undefined}
          />
        </Card>
      ) : (
        <div className="space-y-8">
          {byGrade.map(([grade, list]) => (
            <section key={grade}>
              <h2 className="mb-3 text-xs font-semibold uppercase tracking-wider text-muted">{grade}</h2>
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {list.map((c) => (
                  <Link key={c.id} to={`/app/classes/${c.id}`} className="group rounded-2xl border border-line bg-white p-5 shadow-card transition hover:border-brand-300">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="font-semibold text-ink group-hover:text-brand-700">{c.title}</p>
                        <p className="text-xs text-muted">{c.code}{c.room ? ` · ${c.room}` : ''}</p>
                      </div>
                      <Badge tone={Number(c.student_count) >= Number(c.capacity) ? 'red' : 'green'}>{c.student_count}/{c.capacity}</Badge>
                    </div>
                    <Progress value={(Number(c.student_count) / Number(c.capacity || 1)) * 100} className="mt-4" tone={Number(c.student_count) >= Number(c.capacity) ? 'rose' : 'brand'} />
                    <div className="mt-4 flex items-center justify-between text-xs text-muted">
                      <span className="flex items-center gap-1.5"><Users className="h-3.5 w-3.5" />{c.class_teacher_name || 'No class teacher'}</span>
                      <span className="flex items-center gap-1.5"><BookOpen className="h-3.5 w-3.5" />{c.subject_count} subjects</span>
                    </div>
                  </Link>
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
      {adding && <ClassFormModal onClose={() => setAdding(false)} onDone={reload} />}
      {bulk && <BulkClassesModal onClose={() => setBulk(false)} onDone={reload} />}
    </div>
  );
}

function ClassFormModal({ cls, onClose, onDone }: { cls?: any; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const staff = useApi<any>('/staff?staff_type=teaching');
  const [form, setForm] = useState({ title: cls?.title || '', grade: cls?.grade || '', stream: cls?.stream || '', code: cls?.code || '', room: cls?.room || '', capacity: String(cls?.capacity || 45), class_teacher_id: cls?.class_teacher_id || '' });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const set = (k: string) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const payload = { ...form, title: form.title || `${form.grade}${form.stream ? ` ${form.stream}` : ''}` };
      if (cls) await api.patch(`/classes/${cls.id}`, payload);
      else await api.post('/classes', payload);
      toast(cls ? 'Class updated' : 'Class created');
      onDone();
      onClose();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };
  return (
    <Modal open onClose={onClose} title={cls ? `Edit ${cls.title}` : 'Add a class'} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" form="class-form" loading={saving}>{cls ? 'Save' : 'Create class'}</Button></>}>
      <form id="class-form" onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
        <Field label="Grade / form" required><Input value={form.grade} onChange={set('grade')} required placeholder="e.g. Grade 4" /></Field>
        <Field label="Stream"><Input value={form.stream} onChange={set('stream')} placeholder="e.g. East" /></Field>
        <Field label="Display name" hint="Defaults to grade + stream"><Input value={form.title} onChange={set('title')} placeholder={`${form.grade} ${form.stream}`.trim()} /></Field>
        <Field label="Code"><Input value={form.code} onChange={set('code')} placeholder="auto" /></Field>
        <Field label="Classroom"><Input value={form.room} onChange={set('room')} /></Field>
        <Field label="Capacity"><Input type="number" min={1} value={form.capacity} onChange={set('capacity')} /></Field>
        <Field label="Class teacher" className="sm:col-span-2">
          <Select value={form.class_teacher_id} onChange={set('class_teacher_id')}>
            <option value="">Not assigned</option>
            {staff.data?.staff.map((s: any) => <option key={s.id} value={s.id}>{s.first_name} {s.last_name}</option>)}
          </Select>
        </Field>
        {error && <Notice tone="error" className="sm:col-span-2">{error}</Notice>}
      </form>
    </Modal>
  );
}

const GRADE_PRESETS: Record<string, string[]> = {
  'Pre-primary': ['PP1', 'PP2'],
  'Lower primary': ['Grade 1', 'Grade 2', 'Grade 3'],
  'Upper primary': ['Grade 4', 'Grade 5', 'Grade 6'],
  'Junior school': ['Grade 7', 'Grade 8', 'Grade 9'],
  'Senior school': ['Grade 10', 'Grade 11', 'Grade 12'],
  'Secondary (8-4-4)': ['Form 1', 'Form 2', 'Form 3', 'Form 4'],
};

function BulkClassesModal({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [grades, setGrades] = useState<string[]>([]);
  const [streams, setStreams] = useState('');
  const [capacity, setCapacity] = useState('45');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const streamList = streams.split(',').map((s) => s.trim()).filter(Boolean);
  const toggle = (g: string) => setGrades((list) => (list.includes(g) ? list.filter((x) => x !== g) : [...list, g]));
  const submit = async () => {
    setSaving(true);
    setError('');
    try {
      const data = await api.post('/classes/bulk', { grades, streams: streamList, capacity: Number(capacity) });
      toast(`${data.created} classes created`);
      onDone();
      onClose();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };
  return (
    <Modal open onClose={onClose} size="lg" title="Create classes in bulk" description="Pick the grades you run and list your stream names." footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button onClick={submit} loading={saving} disabled={!grades.length}>Create {grades.length * Math.max(streamList.length, 1) || ''} classes</Button></>}>
      <div className="space-y-5">
        {Object.entries(GRADE_PRESETS).map(([level, list]) => (
          <div key={level}>
            <p className="mb-2 text-xs font-semibold text-muted">{level}</p>
            <div className="flex flex-wrap gap-2">
              {list.map((g) => (
                <button key={g} type="button" onClick={() => toggle(g)} className={cx('rounded-full border px-3 py-1.5 text-sm font-medium transition', grades.includes(g) ? 'border-brand-600 bg-brand-700 text-white' : 'border-line bg-white text-ink hover:border-brand-300')}>
                  {g}
                </button>
              ))}
            </div>
          </div>
        ))}
        <div className="grid gap-4 sm:grid-cols-[1fr_140px]">
          <Field label="Streams" hint="Comma-separated, e.g. East, West — leave empty for one class per grade."><Input value={streams} onChange={(e) => setStreams(e.target.value)} placeholder="East, West" /></Field>
          <Field label="Capacity each"><Input type="number" min={1} value={capacity} onChange={(e) => setCapacity(e.target.value)} /></Field>
        </div>
        {grades.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {grades.flatMap((g) => (streamList.length ? streamList.map((s) => `${g} ${s}`) : [g])).map((name) => <Badge key={name} tone="green">{name}</Badge>)}
          </div>
        )}
        {error && <Notice tone="error">{error}</Notice>}
      </div>
    </Modal>
  );
}

function Subjects({ canManage }: { canManage: boolean }) {
  const toast = useToast();
  const confirm = useConfirm();
  const { data, loading, reload } = useApi<any>('/subjects');
  const [editing, setEditing] = useState<any>(null);
  return (
    <Card padded={false}>
      <div className="flex items-center justify-between border-b border-line px-5 py-4">
        <p className="text-sm text-muted">{data?.subjects.length ?? '…'} subjects / learning areas</p>
        {canManage && <Button size="sm" icon={<Plus className="h-3.5 w-3.5" />} onClick={() => setEditing({})}>Add subject</Button>}
      </div>
      {loading && !data ? <Loading /> : (
        <Table>
          <thead><tr><Th>Code</Th><Th>Subject</Th><Th>Department</Th><Th>Grading</Th><Th align="right">Classes</Th>{canManage && <Th />}</tr></thead>
          <tbody>
            {data.subjects.map((s: any) => (
              <Tr key={s.id}>
                <Td className="font-semibold tabular-nums">{s.code}</Td>
                <Td>{s.name}{!s.is_core && <Badge className="ml-2">Optional</Badge>}</Td>
                <Td className="text-muted">{s.department}</Td>
                <Td className="text-muted">{s.curriculum_type === 'both' ? 'Marks or CBC' : s.curriculum_type === 'cbc' ? 'CBC ratings' : 'Marks'}</Td>
                <Td align="right">{s.class_count}</Td>
                {canManage && (
                  <Td align="right">
                    <div className="flex justify-end gap-1">
                      <Button size="sm" variant="ghost" onClick={() => setEditing(s)} aria-label={`Edit ${s.name}`} icon={<Pencil className="h-3.5 w-3.5" />} />
                      <Button size="sm" variant="ghost" aria-label={`Delete ${s.name}`} icon={<Trash2 className="h-3.5 w-3.5" />} onClick={async () => {
                        if ((await confirm({ title: `Delete ${s.name}?`, danger: true, confirmLabel: 'Delete' })) === false) return;
                        try { await api.del(`/subjects/${s.id}`); toast('Subject deleted'); void reload(); } catch (e: any) { toast(e.message, 'error'); }
                      }} />
                    </div>
                  </Td>
                )}
              </Tr>
            ))}
          </tbody>
        </Table>
      )}
      {editing && <SubjectModal subject={editing} onClose={() => setEditing(null)} onDone={reload} />}
    </Card>
  );
}

function SubjectModal({ subject, onClose, onDone }: { subject: any; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [form, setForm] = useState({ code: subject.code || '', name: subject.name || '', department: subject.department || '', curriculum_type: subject.curriculum_type || 'both', is_core: subject.is_core ?? true });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      if (subject.id) await api.patch(`/subjects/${subject.id}`, form);
      else await api.post('/subjects', form);
      toast('Subject saved');
      onDone();
      onClose();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };
  return (
    <Modal open onClose={onClose} size="sm" title={subject.id ? 'Edit subject' : 'Add subject'} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" form="subject-form" loading={saving}>Save</Button></>}>
      <form id="subject-form" onSubmit={submit} className="space-y-4">
        <div className="grid grid-cols-[110px_1fr] gap-3">
          <Field label="Code" required><Input value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} required /></Field>
          <Field label="Name" required><Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required /></Field>
        </div>
        <Field label="Department" required><Input value={form.department} onChange={(e) => setForm({ ...form, department: e.target.value })} required /></Field>
        <Field label="Grading"><Select value={form.curriculum_type} onChange={(e) => setForm({ ...form, curriculum_type: e.target.value })}><option value="both">Marks or CBC ratings</option><option value="numeric">Marks only</option><option value="cbc">CBC ratings only</option></Select></Field>
        <Checkbox label="Core subject (taken by all learners)" checked={form.is_core} onChange={(v) => setForm({ ...form, is_core: v })} />
        {error && <Notice tone="error">{error}</Notice>}
      </form>
    </Modal>
  );
}

/* ================================================================== */
/* Class detail                                                         */
/* ================================================================== */

export function ClassDetail() {
  const { id } = useParams();
  const { user } = useAuth();
  const toast = useToast();
  const confirm = useConfirm();
  const { data, loading, error, reload } = useApi<any>(`/classes/${id}`);
  const subjects = useApi<any>('/subjects');
  const staff = useApi<any>(can(user, 'leadership') ? '/staff?staff_type=teaching' : null);
  const [editing, setEditing] = useState(false);
  const canManage = canDo(user, 'leadership', 'academics');
  if (loading && !data) return <Loading />;
  if (error) return <ErrorState message={error} onRetry={reload} />;
  if (!data) return null;
  const c = data.class;
  const assigned = new Map<string, any>(data.subjects.map((s: any) => [s.subject_id, s]));

  const assign = async (subjectId: string, teacherId: string) => {
    try {
      if (!teacherId) {
        const existing = assigned.get(subjectId);
        if (existing) await api.del(`/teacher-assignments/${existing.id}`);
      } else {
        await api.post('/teacher-assignments', { class_id: c.id, subject_id: subjectId, teacher_id: teacherId });
      }
      toast('Teaching assignment saved');
      void reload();
    } catch (err: any) {
      toast(err.message, 'error');
    }
  };

  return (
    <div>
      <Link to="/app/classes" className="mb-4 inline-flex items-center gap-1.5 text-sm text-muted hover:text-ink"><ArrowLeft className="h-4 w-4" /> Classes</Link>
      <PageHeader
        title={c.title}
        description={`${c.grade}${c.room ? ` · ${c.room}` : ''} · ${data.students.length} of ${c.capacity} places · Class teacher: ${c.class_teacher_name || 'not assigned'}`}
        actions={
          <>
            <LinkButton to={`/app/attendance?class=${c.id}`} variant="secondary">Take register</LinkButton>
            <LinkButton to={`/app/timetable?class=${c.id}`} variant="secondary">Timetable</LinkButton>
            <LinkButton to={`/app/reports?class=${c.id}`} variant="secondary">Broadsheet</LinkButton>
            {canManage && <Button icon={<Pencil className="h-4 w-4" />} onClick={() => setEditing(true)}>Edit</Button>}
            {canManage && (
              <Button variant="ghost" icon={<Trash2 className="h-4 w-4" />} aria-label="Remove class" onClick={async () => {
                if ((await confirm({ title: `Remove ${c.title}?`, message: 'Classes with history are archived instead of deleted.', danger: true, confirmLabel: 'Remove' })) === false) return;
                try { await api.del(`/classes/${c.id}`); toast('Class removed'); window.history.back(); } catch (e: any) { toast(e.message, 'error'); }
              }} />
            )}
          </>
        }
      />
      <div className="grid gap-6 xl:grid-cols-[1.2fr_1fr]">
        <Card padded={false}>
          <div className="border-b border-line px-5 py-4"><h3 className="text-sm font-semibold">Learners ({data.students.length})</h3></div>
          {!data.students.length ? <EmptyState icon={<Users className="h-5 w-5" />} title="No learners in this class" description="Place learners from their profile or through admissions." /> : (
            <ul className="divide-y divide-line">
              {data.students.map((s: any, i: number) => (
                <li key={s.id}>
                  <Link to={`/app/students/${s.id}`} className="flex items-center gap-3 px-5 py-2.5 hover:bg-brand-50/40">
                    <span className="w-6 text-right text-xs tabular-nums text-muted">{i + 1}</span>
                    <Avatar name={fullName(s)} src={s.avatar_url} size={30} />
                    <span className="flex-1 truncate text-sm font-medium text-ink">{fullName(s)}</span>
                    <span className="text-xs tabular-nums text-muted">{s.student_id}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card>
          <CardHeader title="Subjects & teachers" description={canManage ? 'Choose who teaches each subject in this class.' : undefined} />
          <ul className="space-y-2">
            {(subjects.data?.subjects || []).map((s: any) => {
              const a = assigned.get(s.id);
              return (
                <li key={s.id} className="flex items-center gap-3 rounded-xl border border-line px-3 py-2">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-ink">{s.name}</span>
                    <span className="text-xs text-muted">{s.code}</span>
                  </span>
                  {canManage ? (
                    <Select value={a?.teacher_id || ''} onChange={(e) => void assign(s.id, e.target.value)} className="h-9 max-w-[200px] text-xs" aria-label={`Teacher for ${s.name}`}>
                      <option value="">Not taught</option>
                      {staff.data?.staff.map((t: any) => <option key={t.id} value={t.id}>{t.first_name} {t.last_name}</option>)}
                    </Select>
                  ) : (
                    <span className="text-xs text-muted">{a?.teacher_name || '—'}</span>
                  )}
                </li>
              );
            })}
          </ul>
        </Card>
      </div>
      {editing && <ClassFormModal cls={c} onClose={() => setEditing(false)} onDone={reload} />}
    </div>
  );
}

/* ================================================================== */
/* Timetable                                                            */
/* ================================================================== */

export function Timetable() {
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const isPortal = user?.role === 'parent' || user?.role === 'student';
  const isTeacher = user?.role === 'teacher' && !hasCap(user, 'academics');
  const canEdit = canDo(user, 'leadership', 'academics');
  const [view, setView] = useState<'class' | 'teacher'>(isTeacher && !params.get('class') ? 'teacher' : 'class');
  const classes = useApi<any>(isPortal ? null : '/classes');
  const staff = useApi<any>(isPortal || !can(user, 'staff') ? null : '/staff?staff_type=teaching');
  const children = useApi<any>(isPortal ? '/portal/children' : null);
  const periods = useApi<any>('/timetable/periods');
  const [classId, setClassId] = useState(params.get('class') || '');
  const [teacherId, setTeacherId] = useState('');
  const [studentId, setStudentId] = useState(params.get('student') || '');
  const [editing, setEditing] = useState<{ day: number; period: any; entry?: any } | null>(null);
  const [editingPeriods, setEditingPeriods] = useState(false);

  useEffect(() => {
    if (!classId && classes.data?.classes?.length && !isTeacher) setClassId(classes.data.classes[0].id);
  }, [classes.data, classId, isTeacher]);
  useEffect(() => {
    if (!studentId && children.data?.children?.length) setStudentId(children.data.children[0].id);
  }, [children.data, studentId]);

  const path = isPortal
    ? studentId ? `/timetable${qs({ student_id: studentId })}` : null
    : view === 'teacher'
      ? isTeacher && !teacherId ? '/timetable?mine=true' : teacherId ? `/timetable${qs({ teacher_id: teacherId })}` : null
      : classId ? `/timetable${qs({ class_id: classId })}` : null;
  const { data, loading, reload } = useApi<any>(path);
  const grid = useMemo(() => {
    const map = new Map<string, any>();
    for (const e of data?.entries || []) map.set(`${e.day_of_week}-${e.period_id}`, e);
    return map;
  }, [data]);
  const days = [1, 2, 3, 4, 5];
  const editable = canEdit && view === 'class' && Boolean(classId);

  return (
    <div>
      <PageHeader
        title="Timetable"
        description={editable ? 'Click any lesson slot to set the subject. Teacher and room clashes are blocked automatically.' : 'Weekly lesson schedule.'}
        actions={
          <>
            <Button variant="secondary" icon={<Printer className="h-4 w-4" />} onClick={() => window.print()}>Print</Button>
            {canEdit && <Button variant="secondary" icon={<Clock className="h-4 w-4" />} onClick={() => setEditingPeriods(true)}>Bell schedule</Button>}
          </>
        }
      />
      <div className="no-print mb-4 flex flex-wrap gap-3">
        {isPortal ? (
          children.data?.children?.length > 1 && (
            <Select value={studentId} onChange={(e) => setStudentId(e.target.value)} className="max-w-xs">
              {children.data.children.map((c: any) => <option key={c.id} value={c.id}>{c.first_name} {c.last_name}</option>)}
            </Select>
          )
        ) : (
          <>
            <div className="flex rounded-lg border border-line bg-white p-1 text-sm">
              {(['class', 'teacher'] as const).map((v) => (
                <button key={v} type="button" onClick={() => setView(v)} className={cx('rounded-md px-3 py-1.5 font-medium', view === v ? 'bg-brand-700 text-white' : 'text-muted')}>
                  {v === 'class' ? 'By class' : isTeacher ? 'My timetable' : 'By teacher'}
                </button>
              ))}
            </div>
            {view === 'class' ? (
              <Select value={classId} onChange={(e) => { setClassId(e.target.value); setParams({ class: e.target.value }); }} className="max-w-xs" aria-label="Class">
                {classes.data?.classes.map((c: any) => <option key={c.id} value={c.id}>{c.title}</option>)}
              </Select>
            ) : (
              !isTeacher && (
                <Select value={teacherId} onChange={(e) => setTeacherId(e.target.value)} className="max-w-xs" aria-label="Teacher">
                  <option value="">Choose a teacher</option>
                  {staff.data?.staff.map((s: any) => <option key={s.id} value={s.id}>{s.first_name} {s.last_name}</option>)}
                </Select>
              )
            )}
          </>
        )}
      </div>
      <Card padded={false} className="print-sheet">
        {(loading && !data) || !periods.data ? <Loading /> : !path ? <EmptyState title="Choose a class or teacher" /> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] border-collapse text-sm">
              <thead>
                <tr>
                  <th className="w-28 border-b border-r border-line bg-slate-50/70 px-3 py-2.5 text-left text-[11px] font-semibold uppercase text-muted">Time</th>
                  {days.map((d) => <th key={d} className="border-b border-line bg-slate-50/70 px-3 py-2.5 text-left text-[11px] font-semibold uppercase text-muted">{DAYS[d]}</th>)}
                </tr>
              </thead>
              <tbody>
                {periods.data.periods.map((p: any) =>
                  p.is_break ? (
                    <tr key={p.id}>
                      <td className="border-b border-r border-line bg-paper px-3 py-1.5 text-[11px] tabular-nums text-muted">{p.start_time}–{p.end_time}</td>
                      <td colSpan={5} className="border-b border-line bg-paper px-3 py-1.5 text-center text-[11px] font-semibold uppercase tracking-wider text-muted">{p.name}</td>
                    </tr>
                  ) : (
                    <tr key={p.id}>
                      <td className="border-b border-r border-line px-3 py-2 align-top">
                        <span className="block text-xs font-semibold text-ink">{p.name}</span>
                        <span className="text-[11px] tabular-nums text-muted">{p.start_time}–{p.end_time}</span>
                      </td>
                      {days.map((d) => {
                        const e = grid.get(`${d}-${p.id}`);
                        const content = e ? (
                          <>
                            <span className="block truncate text-xs font-semibold text-brand-800">{e.subject_name || '—'}</span>
                            <span className="block truncate text-[11px] text-muted">{view === 'teacher' ? e.class_name : e.teacher_name || 'No teacher'}{e.room ? ` · ${e.room}` : ''}</span>
                          </>
                        ) : editable ? <span className="text-[11px] text-slate-300">+ Add</span> : null;
                        return (
                          <td key={d} className="border-b border-line p-1 align-top">
                            {editable ? (
                              <button type="button" onClick={() => setEditing({ day: d, period: p, entry: e })} className={cx('h-full min-h-[48px] w-full rounded-lg px-2 py-1.5 text-left transition', e ? 'bg-brand-50 hover:bg-brand-100' : 'hover:bg-slate-50')}>
                                {content}
                              </button>
                            ) : (
                              <div className={cx('min-h-[48px] rounded-lg px-2 py-1.5', e && 'bg-brand-50')}>{content}</div>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  )
                )}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {editing && <SlotModal classId={classId} slot={editing} onClose={() => setEditing(null)} onDone={reload} />}
      {editingPeriods && periods.data && <PeriodsModal periods={periods.data.periods} onClose={() => setEditingPeriods(false)} onDone={() => { void periods.reload(); }} />}
    </div>
  );
}

function SlotModal({ classId, slot, onClose, onDone }: { classId: string; slot: { day: number; period: any; entry?: any }; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const assignments = useApi<any>(`/teacher-assignments?class_id=${classId}`);
  const subjects = useApi<any>('/subjects');
  const [subjectId, setSubjectId] = useState(slot.entry?.subject_id || '');
  const [room, setRoom] = useState(slot.entry?.room || '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const teacherFor = (id: string) => assignments.data?.assignments.find((a: any) => a.subject_id === id)?.teacher_name;
  const save = async (clear = false) => {
    setSaving(true);
    setError('');
    try {
      await api.put('/timetable/entries', { class_id: classId, day_of_week: slot.day, period_id: slot.period.id, subject_id: clear ? null : subjectId, room: room || null });
      toast(clear ? 'Slot cleared' : 'Lesson saved');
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
      size="sm"
      title={`${DAYS[slot.day]} · ${slot.period.name}`}
      description={`${slot.period.start_time}–${slot.period.end_time}`}
      footer={<>{slot.entry && <Button variant="ghost" className="mr-auto text-rose-700" onClick={() => save(true)}>Clear slot</Button>}<Button variant="secondary" onClick={onClose}>Cancel</Button><Button onClick={() => save()} loading={saving} disabled={!subjectId}>Save lesson</Button></>}
    >
      <div className="space-y-4">
        <Field label="Subject">
          <Select value={subjectId} onChange={(e) => setSubjectId(e.target.value)}>
            <option value="">Choose a subject</option>
            {subjects.data?.subjects.map((s: any) => <option key={s.id} value={s.id}>{s.name}{teacherFor(s.id) ? ` — ${teacherFor(s.id)}` : ''}</option>)}
          </Select>
        </Field>
        {subjectId && !teacherFor(subjectId) && <Notice tone="warning">No teacher is assigned to this subject for this class yet. Assign one on the class page.</Notice>}
        <Field label="Room (optional)" hint="Only needed for labs, halls or shared rooms."><Input value={room} onChange={(e) => setRoom(e.target.value)} placeholder="e.g. Science lab" /></Field>
        {error && <Notice tone="error">{error}</Notice>}
      </div>
    </Modal>
  );
}

function PeriodsModal({ periods, onClose, onDone }: { periods: any[]; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [rows, setRows] = useState(periods.map((p) => ({ ...p })));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const update = (i: number, key: string, value: any) => setRows((r) => r.map((row, j) => (j === i ? { ...row, [key]: value } : row)));
  const save = async () => {
    setSaving(true);
    setError('');
    try {
      await api.put('/timetable/periods', { periods: rows });
      toast('Bell schedule saved');
      onDone();
      onClose();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };
  return (
    <Modal open onClose={onClose} size="lg" title="Bell schedule" description="Lesson and break times used by every class timetable." footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button onClick={save} loading={saving}>Save schedule</Button></>}>
      <div className="space-y-2">
        {rows.map((r, i) => (
          <div key={r.id || i} className="grid grid-cols-[1fr_100px_100px_auto_auto] items-center gap-2">
            <Input value={r.name} onChange={(e) => update(i, 'name', e.target.value)} aria-label="Period name" />
            <Input type="time" value={r.start_time} onChange={(e) => update(i, 'start_time', e.target.value)} aria-label="Start" />
            <Input type="time" value={r.end_time} onChange={(e) => update(i, 'end_time', e.target.value)} aria-label="End" />
            <label className="flex items-center gap-1.5 text-xs text-muted"><input type="checkbox" checked={r.is_break} onChange={(e) => update(i, 'is_break', e.target.checked)} className="accent-brand-600" /> Break</label>
            <Button size="sm" variant="ghost" aria-label="Remove" icon={<Trash2 className="h-3.5 w-3.5" />} onClick={() => setRows((list) => list.filter((_, j) => j !== i))} />
          </div>
        ))}
        <Button size="sm" variant="secondary" icon={<Plus className="h-3.5 w-3.5" />} onClick={() => {
          const last = rows[rows.length - 1];
          setRows([...rows, { name: `Lesson ${rows.filter((r) => !r.is_break).length + 1}`, start_time: last?.end_time || '08:00', end_time: last?.end_time || '08:40', is_break: false }]);
        }}>Add period</Button>
        <Notice tone="warning" className="mt-3">Removing a period also removes the lessons scheduled in it.</Notice>
        {error && <Notice tone="error">{error}</Notice>}
      </div>
    </Modal>
  );
}
