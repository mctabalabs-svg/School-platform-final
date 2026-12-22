import { FormEvent, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ArrowLeft, ClipboardList, ExternalLink, NotebookPen, Plus, Save, Trash2 } from 'lucide-react';
import { useAuth, hasCap } from '../../lib/auth';
import { api, qs } from '../../lib/api';
import { useApi } from '../../lib/useApi';
import { formatDate, fullName, titleCase } from '../../lib/format';
import { Avatar, Badge, Button, Card, EmptyState, ErrorState, Field, Input, Loading, Modal, Notice, PageHeader, Select, Table, Td, Textarea, Th, Tr, useConfirm, useToast } from '../../ui';

const TYPES = [
  ['CAT', 'Continuous assessment (CAT)'],
  ['MIDTERM', 'Mid-term exam'],
  ['END_TERM', 'End-term exam'],
  ['HOMEWORK', 'Homework'],
  ['PROJECT', 'Project'],
  ['PRACTICAL', 'Practical'],
  ['QUIZ', 'Quiz'],
  ['STRAND_EVALUATION', 'CBC strand evaluation'],
];

export default function Gradebook() {
  const [params, setParams] = useSearchParams();
  const selected = params.get('assessment');
  return selected ? <MarksEntry id={selected} onBack={() => setParams({})} /> : <AssessmentList onOpen={(id) => setParams({ assessment: id })} />;
}

function AssessmentList({ onOpen }: { onOpen: (id: string) => void }) {
  const { user } = useAuth();
  const [classId, setClassId] = useState('');
  const [subjectId, setSubjectId] = useState('');
  // Teachers see their own classes; HODs and academic leaders see every class.
  const narrow = user?.role === 'teacher' && !hasCap(user, 'academics') && !user?.departments_led?.length;
  const classes = useApi<any>(`/classes${narrow ? '?mine=true' : ''}`);
  const subjects = useApi<any>('/subjects');
  const { data, loading, error, reload } = useApi<any>(`/assessments${qs({ class_id: classId, subject_id: subjectId })}`);
  const [creating, setCreating] = useState(false);
  return (
    <div>
      <PageHeader title="Gradebook" description="Create assessments and enter marks. Grades, CBC ratings and positions are calculated for you." actions={<Button icon={<Plus className="h-4 w-4" />} onClick={() => setCreating(true)}>New assessment</Button>} />
      <div className="mb-4 flex flex-wrap gap-3">
        <Select value={classId} onChange={(e) => setClassId(e.target.value)} className="max-w-xs" aria-label="Class"><option value="">All classes</option>{classes.data?.classes.map((c: any) => <option key={c.id} value={c.id}>{c.title}</option>)}</Select>
        <Select value={subjectId} onChange={(e) => setSubjectId(e.target.value)} className="max-w-xs" aria-label="Subject"><option value="">All subjects</option>{subjects.data?.subjects.map((s: any) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select>
      </div>
      <Card padded={false}>
        {loading && !data ? <Loading /> : error ? <div className="p-5"><ErrorState message={error} onRetry={reload} /></div> : !data.assessments.length ? (
          <EmptyState icon={<NotebookPen className="h-5 w-5" />} title="No assessments yet" description="Create a CAT, exam or homework task to start entering marks." action={<Button onClick={() => setCreating(true)}>New assessment</Button>} />
        ) : (
          <Table>
            <thead><tr><Th>Assessment</Th><Th>Class</Th><Th>Subject</Th><Th>Type</Th><Th align="right">Weight</Th><Th align="right">Marked</Th><Th align="right">Average</Th></tr></thead>
            <tbody>
              {data.assessments.map((a: any) => (
                <Tr key={a.id} onClick={() => onOpen(a.id)}>
                  <Td><span className="block font-medium text-ink">{a.title}</span><span className="text-xs text-muted">{a.term_name}{a.due_date ? ` · due ${formatDate(a.due_date)}` : ''}</span></Td>
                  <Td>{a.class_name}</Td>
                  <Td className="text-muted">{a.subject_name}</Td>
                  <Td><Badge>{titleCase(a.assessment_type.toLowerCase())}</Badge>{!a.is_published && <Badge tone="gold" className="ml-1">Draft</Badge>}</Td>
                  <Td align="right">{Number(a.weightage) ? `${Number(a.weightage)}%` : '—'}</Td>
                  <Td align="right">{a.results_count}</Td>
                  <Td align="right">{a.average ? `${a.average}%` : '—'}</Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
      {creating && <AssessmentModal classes={classes.data?.classes || []} onClose={() => setCreating(false)} onCreated={(id) => onOpen(id)} />}
    </div>
  );
}

function AssessmentModal({ classes, onClose, onCreated }: { classes: any[]; onClose: () => void; onCreated: (id: string) => void }) {
  const { user } = useAuth();
  const toast = useToast();
  const [form, setForm] = useState({ title: '', class_id: classes[0]?.id || '', subject_id: '', assessment_type: 'CAT', evaluation_system: 'numeric', max_score: '100', weightage: '30', strand_name: '', sub_strand: '', due_date: '', instructions: '' });
  const narrow = user?.role === 'teacher' && !hasCap(user, 'academics');
  const mine = useApi<any>(narrow && form.class_id ? `/teacher-assignments?mine=true&class_id=${form.class_id}` : null);
  const allSubjects = useApi<any>('/subjects');
  // Heads of department may also set assessments in their department's subjects.
  const deptSubjects = (allSubjects.data?.subjects || []).filter((s: any) => user?.departments_led?.includes(s.department));
  const subjectOptions = narrow
    ? [...new Map([...(mine.data?.assignments || []).map((a: any) => [a.subject_id, { id: a.subject_id, name: a.subject_name }]), ...deptSubjects.map((s: any) => [s.id, s])]).values()]
    : allSubjects.data?.subjects || [];
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const set = (k: string) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const isTask = ['HOMEWORK', 'PROJECT', 'PRACTICAL'].includes(form.assessment_type);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const data = await api.post('/assessments', form);
      toast('Assessment created');
      onCreated(data.assessment.id);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };
  return (
    <Modal open onClose={onClose} size="lg" title="New assessment" footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" form="asm-form" loading={saving}>Create & enter marks</Button></>}>
      <form id="asm-form" onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
        <Field label="Title" required className="sm:col-span-2"><Input value={form.title} onChange={set('title')} required placeholder="e.g. Mathematics mid-term exam" /></Field>
        <Field label="Class" required><Select value={form.class_id} onChange={set('class_id')} required>{classes.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}</Select></Field>
        <Field label="Subject" required><Select value={form.subject_id} onChange={set('subject_id')} required><option value="">Choose a subject</option>{subjectOptions.map((s: any) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select></Field>
        <Field label="Type"><Select value={form.assessment_type} onChange={set('assessment_type')}>{TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select></Field>
        <Field label="Grading"><Select value={form.evaluation_system} onChange={set('evaluation_system')}><option value="numeric">Marks (scores)</option><option value="cbc">CBC ratings (EE/ME/AE/BE)</option></Select></Field>
        {form.evaluation_system === 'numeric' && <Field label="Out of"><Input type="number" min={1} value={form.max_score} onChange={set('max_score')} /></Field>}
        <Field label="Weight in term grade (%)" hint="Use 0 for practice work that should not count."><Input type="number" min={0} max={100} value={form.weightage} onChange={set('weightage')} /></Field>
        {form.evaluation_system === 'cbc' && (
          <>
            <Field label="Strand"><Input value={form.strand_name} onChange={set('strand_name')} /></Field>
            <Field label="Sub-strand"><Input value={form.sub_strand} onChange={set('sub_strand')} /></Field>
          </>
        )}
        {isTask && (
          <>
            <Field label="Due date"><Input type="date" value={form.due_date} onChange={set('due_date')} /></Field>
            <Field label="Instructions for learners" className="sm:col-span-2" hint="Learners see this in their portal and can submit their work online."><Textarea value={form.instructions} onChange={set('instructions')} /></Field>
          </>
        )}
        {error && <Notice tone="error" className="sm:col-span-2">{error}</Notice>}
      </form>
    </Modal>
  );
}

const CBC = ['EE', 'ME', 'AE', 'BE'];

function MarksEntry({ id, onBack }: { id: string; onBack: () => void }) {
  const toast = useToast();
  const confirm = useConfirm();
  const { data, loading, error, reload } = useApi<any>(`/assessments/${id}/gradebook`);
  const [entries, setEntries] = useState<Record<string, { score: string; cbc_rating: string; comment: string }>>({});
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [viewing, setViewing] = useState<any>(null);

  useEffect(() => {
    if (!data) return;
    setEntries(Object.fromEntries(data.students.map((s: any) => [s.id, { score: s.result?.raw_score != null ? String(Number(s.result.raw_score)) : '', cbc_rating: s.result?.cbc_rating || '', comment: s.result?.teacher_comment || '' }])));
    setDirty(false);
  }, [data]);

  const a = data?.assessment;
  const isCbc = a?.evaluation_system === 'cbc';
  const max = Number(a?.max_score || 100);

  const stats = useMemo(() => {
    const scores = Object.values(entries).map((e) => Number(e.score)).filter((n, i) => Object.values(entries)[i].score !== '' && Number.isFinite(n));
    if (!scores.length) return null;
    const pct = scores.map((s) => (s / max) * 100);
    return { count: scores.length, avg: pct.reduce((x, y) => x + y, 0) / pct.length, hi: Math.max(...pct), lo: Math.min(...pct) };
  }, [entries, max]);

  const update = (sid: string, key: 'score' | 'cbc_rating' | 'comment', value: string) => {
    setEntries((e) => ({ ...e, [sid]: { ...e[sid], [key]: value } }));
    setDirty(true);
  };

  const save = async () => {
    const invalid = Object.values(entries).find((e) => e.score !== '' && (Number(e.score) < 0 || Number(e.score) > max || !Number.isFinite(Number(e.score))));
    if (invalid) return toast(`Scores must be between 0 and ${max}.`, 'error');
    setSaving(true);
    try {
      const results = Object.entries(entries).map(([student_id, e]) => ({ student_id, score: isCbc ? null : e.score === '' ? null : Number(e.score), cbc_rating: e.cbc_rating || null, comment: e.comment || null }));
      const res = await api.put(`/assessments/${id}/results`, { results });
      toast(`${res.saved} results saved`);
      void reload();
    } catch (err: any) {
      toast(err.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  if (loading && !data) return <Loading />;
  if (error) return <ErrorState message={error} onRetry={reload} />;
  if (!data) return null;

  return (
    <div>
      <button type="button" onClick={onBack} className="mb-4 inline-flex items-center gap-1.5 text-sm text-muted hover:text-ink"><ArrowLeft className="h-4 w-4" /> All assessments</button>
      <PageHeader
        title={a.title}
        description={`${a.class_name} · ${a.subject_name} · ${isCbc ? 'CBC ratings' : `out of ${max}`}${Number(a.weightage) ? ` · ${Number(a.weightage)}% of term grade` : ''}`}
        actions={
          <>
            <Button variant="ghost" icon={<Trash2 className="h-4 w-4" />} aria-label="Delete assessment" onClick={async () => {
              if ((await confirm({ title: 'Delete this assessment?', message: 'All marks entered for it will be removed.', danger: true, confirmLabel: 'Delete' })) === false) return;
              await api.del(`/assessments/${id}`);
              toast('Assessment deleted');
              onBack();
            }} />
            <Button icon={<Save className="h-4 w-4" />} onClick={save} loading={saving} disabled={!dirty}>Save marks</Button>
          </>
        }
      />
      {stats && !isCbc && (
        <div className="mb-4 flex flex-wrap gap-2 text-xs">
          <Badge tone="green">{stats.count}/{data.students.length} marked</Badge>
          <Badge>Average {stats.avg.toFixed(1)}%</Badge>
          <Badge>Highest {stats.hi.toFixed(0)}%</Badge>
          <Badge>Lowest {stats.lo.toFixed(0)}%</Badge>
        </div>
      )}
      {a.instructions && <Notice tone="info" className="mb-4">{a.instructions}</Notice>}
      <Card padded={false}>
        {!data.students.length ? <EmptyState title="No learners in this class" /> : (
          <Table>
            <thead><tr><Th>#</Th><Th>Learner</Th><Th>{isCbc ? 'Rating' : `Score / ${max}`}</Th>{!isCbc && <Th>Grade</Th>}<Th>Comment</Th>{data.students.some((s: any) => s.submission) && <Th>Submission</Th>}</tr></thead>
            <tbody>
              {data.students.map((s: any, i: number) => {
                const e = entries[s.id] || { score: '', cbc_rating: '', comment: '' };
                const pct = e.score === '' ? null : (Number(e.score) / max) * 100;
                const out = pct !== null && (pct < 0 || pct > 100);
                return (
                  <Tr key={s.id}>
                    <Td className="w-10 text-xs tabular-nums text-muted">{i + 1}</Td>
                    <Td><div className="flex items-center gap-2.5"><Avatar name={fullName(s)} size={28} /><span className="font-medium text-ink">{fullName(s)}</span></div></Td>
                    <Td className="w-40">
                      {isCbc ? (
                        <Select value={e.cbc_rating} onChange={(ev) => update(s.id, 'cbc_rating', ev.target.value)} className="h-9" aria-label={`Rating for ${fullName(s)}`}>
                          <option value="">—</option>
                          {CBC.map((r) => <option key={r}>{r}</option>)}
                        </Select>
                      ) : (
                        <Input type="number" inputMode="decimal" min={0} max={max} step="0.5" value={e.score} onChange={(ev) => update(s.id, 'score', ev.target.value)} className={`h-9 tabular-nums ${out ? 'border-rose-400 ring-2 ring-rose-100' : ''}`} aria-label={`Score for ${fullName(s)}`}
                          onKeyDown={(ev) => { if (ev.key === 'Enter') { ev.preventDefault(); (document.querySelectorAll<HTMLInputElement>('input[type=number]')[i + 1])?.focus(); } }} />
                      )}
                    </Td>
                    {!isCbc && <Td className="w-20">{pct !== null && !out ? <Badge tone={pct >= 70 ? 'green' : pct >= 40 ? 'gold' : 'red'}>{Math.round(pct)}%</Badge> : s.result?.grade_letter || '—'}</Td>}
                    <Td><Input value={e.comment} onChange={(ev) => update(s.id, 'comment', ev.target.value)} placeholder="Optional" className="h-9 min-w-[200px]" aria-label={`Comment for ${fullName(s)}`} /></Td>
                    {data.students.some((x: any) => x.submission) && (
                      <Td>{s.submission ? <Button size="sm" variant="ghost" icon={<ClipboardList className="h-3.5 w-3.5" />} onClick={() => setViewing(s)}>View</Button> : <span className="text-xs text-muted">—</span>}</Td>
                    )}
                  </Tr>
                );
              })}
            </tbody>
          </Table>
        )}
      </Card>
      {viewing && <SubmissionModal assessmentId={id} student={viewing} onClose={() => setViewing(null)} />}
    </div>
  );
}

function SubmissionModal({ assessmentId, student, onClose }: { assessmentId: string; student: any; onClose: () => void }) {
  const { data } = useApi<any>(`/assessments/${assessmentId}/submissions`);
  const sub = data?.submissions.find((x: any) => x.student_id === student.id);
  return (
    <Modal open onClose={onClose} title={`${fullName(student)}’s submission`} description={sub ? `Submitted ${formatDate(sub.submitted_at)}` : undefined}>
      {!sub ? <Loading /> : (
        <div className="space-y-4 text-sm">
          {sub.submission_text && <div className="whitespace-pre-wrap rounded-xl bg-paper p-4 text-ink">{sub.submission_text}</div>}
          {sub.external_link && <a href={sub.external_link} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1.5 font-semibold text-brand-700">Open linked work <ExternalLink className="h-3.5 w-3.5" /></a>}
          {sub.comments && <p className="text-muted">Note from learner: {sub.comments}</p>}
        </div>
      )}
    </Modal>
  );
}
