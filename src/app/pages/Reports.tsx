import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Download, FileSpreadsheet, Printer, Save } from 'lucide-react';
import { can, useAuth, hasCap } from '../../lib/auth';
import { api, qs } from '../../lib/api';
import { useApi } from '../../lib/useApi';
import { downloadCsv, formatDate, fullName } from '../../lib/format';
import { Badge, Button, Card, EmptyState, ErrorState, Field, Input, Loading, Notice, PageHeader, Select, Table, Tabs, Td, Textarea, Th, Tr, cx, useToast } from '../../ui';

export default function Reports() {
  const { user } = useAuth();
  const [params] = useSearchParams();
  const isPortal = user?.role === 'parent' || user?.role === 'student';
  const [tab, setTab] = useState<'card' | 'broadsheet'>(params.get('class') ? 'broadsheet' : 'card');
  const years = useApi<any>('/academic-years');
  const [termId, setTermId] = useState('');
  useEffect(() => {
    if (!termId && years.data?.terms?.length) setTermId((years.data.terms.find((t: any) => t.is_active) || years.data.terms[0]).id);
  }, [years.data, termId]);

  return (
    <div>
      <PageHeader
        title="Report cards"
        description={isPortal ? 'Term results, teacher comments and attendance.' : 'Printable report cards and class broadsheets with positions.'}
        actions={
          <div className="no-print flex gap-2">
            <Select value={termId} onChange={(e) => setTermId(e.target.value)} aria-label="Term" className="w-48">
              {years.data?.terms.map((t: any) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </Select>
            <Button variant="secondary" icon={<Printer className="h-4 w-4" />} onClick={() => window.print()}>Print</Button>
          </div>
        }
      />
      {!isPortal && <div className="no-print"><Tabs tabs={[{ id: 'card', label: 'Report card' }, { id: 'broadsheet', label: 'Class broadsheet' }]} value={tab} onChange={setTab} /></div>}
      {termId && (tab === 'card' || isPortal ? <ReportCardView termId={termId} /> : <Broadsheet termId={termId} />)}
    </div>
  );
}

function StudentPicker({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  const { user } = useAuth();
  const isPortal = user?.role === 'parent' || user?.role === 'student';
  const children = useApi<any>(isPortal ? '/portal/children' : null);
  const classes = useApi<any>(isPortal ? null : `/classes${user?.role === 'teacher' && !hasCap(user, 'academics') ? '?mine=true' : ''}`);
  const [classId, setClassId] = useState('');
  // When opened for a specific learner (e.g. from their profile), start in their class.
  const [initialId] = useState(value);
  const initial = useApi<any>(!isPortal && initialId ? `/students/${initialId}` : null);
  const roster = useApi<any>(!isPortal && classId ? `/students${qs({ class_id: classId, limit: 200 })}` : null);

  useEffect(() => {
    if (isPortal && !value && children.data?.children?.length) onChange(children.data.children[0].id);
  }, [isPortal, children.data, value, onChange]);
  useEffect(() => {
    if (isPortal || classId) return;
    if (initialId && initial.loading) return;
    const preferred = initial.data?.student?.class_id;
    if (preferred) setClassId(preferred);
    else if (classes.data?.classes?.length) setClassId(classes.data.classes[0].id);
  }, [isPortal, classes.data, classId, initialId, initial.data, initial.loading]);
  useEffect(() => {
    if (!isPortal && roster.data?.students?.length && !roster.data.students.some((s: any) => s.id === value)) onChange(roster.data.students[0].id);
  }, [isPortal, roster.data, value, onChange]);

  if (isPortal) {
    if ((children.data?.children?.length || 0) < 2) return null;
    return (
      <Select value={value} onChange={(e) => onChange(e.target.value)} className="max-w-xs" aria-label="Child">
        {children.data.children.map((c: any) => <option key={c.id} value={c.id}>{c.first_name} {c.last_name}</option>)}
      </Select>
    );
  }
  return (
    <div className="flex flex-wrap gap-3">
      <Select value={classId} onChange={(e) => setClassId(e.target.value)} className="max-w-[200px]" aria-label="Class">
        {classes.data?.classes.map((c: any) => <option key={c.id} value={c.id}>{c.title}</option>)}
      </Select>
      <Select value={value} onChange={(e) => onChange(e.target.value)} className="max-w-xs" aria-label="Student">
        {roster.data?.students.map((s: any) => <option key={s.id} value={s.id}>{fullName(s)}</option>)}
      </Select>
    </div>
  );
}

function ReportCardView({ termId }: { termId: string }) {
  const [params] = useSearchParams();
  const [studentId, setStudentId] = useState(params.get('student') || '');
  const { data, loading, error, reload } = useApi<any>(studentId ? `/report-cards/student/${studentId}${qs({ term_id: termId })}` : null);
  return (
    <div>
      <div className="no-print mb-4"><StudentPicker value={studentId} onChange={setStudentId} /></div>
      {!studentId ? <Card><EmptyState icon={<FileSpreadsheet className="h-5 w-5" />} title="Choose a learner" /></Card> : loading && !data ? <Loading /> : error ? <ErrorState message={error} onRetry={reload} /> : data && <ReportCard card={data} onSaved={reload} />}
    </div>
  );
}

function ReportCard({ card, onSaved }: { card: any; onSaved: () => void }) {
  const { user } = useAuth();
  const toast = useToast();
  const s = card.student;
  const canComment = can(user, 'academic');
  const isLeader = can(user, 'leadership');
  const [comments, setComments] = useState({ class_teacher_comment: '', principal_comment: '', conduct: '', next_term_begins: '' });
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    setComments({
      class_teacher_comment: card.comments?.class_teacher_comment || '',
      principal_comment: card.comments?.principal_comment || '',
      conduct: card.comments?.conduct || '',
      next_term_begins: card.comments?.next_term_begins ? String(card.comments.next_term_begins).slice(0, 10) : '',
    });
  }, [card]);
  const att = card.attendance;
  const attRate = Number(att.total) ? Math.round((Number(att.attended) / Number(att.total)) * 100) : null;

  const save = async () => {
    setSaving(true);
    try {
      const payload: Record<string, any> = { student_id: s.id, term_id: card.term.id, class_teacher_comment: comments.class_teacher_comment || null, conduct: comments.conduct || null, next_term_begins: comments.next_term_begins || null };
      if (isLeader) payload.principal_comment = comments.principal_comment || null;
      await api.put('/report-cards/comments', payload);
      toast('Comments saved');
      onSaved();
    } catch (err: any) {
      toast(err.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="grid gap-6 xl:grid-cols-[1fr_340px]">
      <article className="print-sheet rounded-2xl border border-line bg-white p-6 shadow-card sm:p-10">
        <header className="flex items-start justify-between gap-6 border-b-2 border-brand-800 pb-5">
          <div className="flex items-center gap-4">
            {card.school.logo_url && <img src={card.school.logo_url} alt="" className="h-16 w-16 object-contain" />}
            <div>
              <h2 className="font-display text-2xl font-semibold text-brand-900">{card.school.name}</h2>
              {card.school.motto && <p className="text-sm italic text-muted">{card.school.motto}</p>}
              <p className="text-xs text-muted">{[card.school.address, card.school.phone, card.school.email].filter(Boolean).join(' · ')}</p>
            </div>
          </div>
          <div className="text-right">
            <p className="text-xs font-semibold uppercase tracking-wider text-gold-600">Progress report</p>
            <p className="text-sm font-semibold text-ink">{card.term?.name}</p>
          </div>
        </header>
        <section className="mt-5 grid grid-cols-2 gap-x-6 gap-y-2 text-sm sm:grid-cols-4">
          <div><p className="text-xs text-muted">Learner</p><p className="font-semibold">{fullName(s)}</p></div>
          <div><p className="text-xs text-muted">Admission no.</p><p className="font-semibold">{s.student_id}</p></div>
          <div><p className="text-xs text-muted">Class</p><p className="font-semibold">{s.class_name || '—'}</p></div>
          <div><p className="text-xs text-muted">Class teacher</p><p className="font-semibold">{s.class_teacher_name || '—'}</p></div>
        </section>
        {!card.subjects.length ? (
          <Notice tone="info" className="mt-6">No published results for this term yet.</Notice>
        ) : (
          <table className="mt-6 w-full border-collapse text-sm">
            <thead>
              <tr className="bg-brand-50 text-left text-[11px] uppercase tracking-wide text-brand-800">
                <th className="px-3 py-2">Subject</th>
                <th className="px-3 py-2 text-right">Score</th>
                <th className="px-3 py-2 text-center">Grade</th>
                <th className="px-3 py-2 text-center">CBC</th>
                <th className="px-3 py-2">Teacher’s remark</th>
              </tr>
            </thead>
            <tbody>
              {card.subjects.map((sub: any) => (
                <tr key={sub.subject_id} className="border-b border-line">
                  <td className="px-3 py-2 font-medium">{sub.subject}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{sub.score}%</td>
                  <td className="px-3 py-2 text-center font-semibold">{sub.grade}</td>
                  <td className="px-3 py-2 text-center"><span className={cx('rounded-full px-2 py-0.5 text-xs font-semibold', sub.cbc === 'EE' ? 'bg-brand-50 text-brand-700' : sub.cbc === 'ME' ? 'bg-sky-50 text-sky-700' : sub.cbc === 'AE' ? 'bg-gold-50 text-gold-600' : 'bg-rose-50 text-rose-700')}>{sub.cbc || '—'}</span></td>
                  <td className="px-3 py-2 text-xs text-muted">{sub.comment}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <section className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-4">
          {[
            ['Average', card.average === null ? '—' : `${card.average}%`],
            ['Overall grade', card.overall ? `${card.overall.grade}${card.overall.cbc ? ` · ${card.overall.cbc}` : ''}` : '—'],
            ['Position', card.position ? `${card.position} of ${card.class_size}` : '—'],
            ['Attendance', attRate === null ? '—' : `${attRate}% (${att.attended}/${att.total} days)`],
          ].map(([k, v]) => (
            <div key={k} className="rounded-xl border border-line p-3">
              <p className="text-[11px] text-muted">{k}</p>
              <p className="mt-0.5 font-semibold">{v}</p>
            </div>
          ))}
        </section>
        <section className="mt-6 space-y-4 text-sm">
          <div><p className="text-xs font-semibold text-muted">Class teacher’s comment</p><p className="mt-1 min-h-[1.5em] border-b border-dotted border-slate-300 pb-1">{card.comments?.class_teacher_comment || ''}</p></div>
          <div><p className="text-xs font-semibold text-muted">Principal’s comment</p><p className="mt-1 min-h-[1.5em] border-b border-dotted border-slate-300 pb-1">{card.comments?.principal_comment || ''}</p></div>
          <div className="flex flex-wrap justify-between gap-4 text-xs text-muted">
            <span>Conduct: <strong className="text-ink">{card.comments?.conduct || '—'}</strong></span>
            <span>Next term begins: <strong className="text-ink">{formatDate(card.comments?.next_term_begins)}</strong></span>
          </div>
        </section>
        <footer className="mt-10 grid grid-cols-2 gap-10 text-xs text-muted">
          <div className="border-t border-slate-400 pt-1">Class teacher’s signature</div>
          <div className="border-t border-slate-400 pt-1">Principal’s signature & stamp</div>
        </footer>
      </article>

      {canComment && (
        <Card className="no-print h-fit">
          <h3 className="text-sm font-semibold">Comments</h3>
          <div className="mt-4 space-y-4">
            <Field label="Class teacher’s comment"><Textarea value={comments.class_teacher_comment} onChange={(e) => setComments({ ...comments, class_teacher_comment: e.target.value })} /></Field>
            {isLeader && <Field label="Principal’s comment"><Textarea value={comments.principal_comment} onChange={(e) => setComments({ ...comments, principal_comment: e.target.value })} /></Field>}
            <Field label="Conduct"><Select value={comments.conduct} onChange={(e) => setComments({ ...comments, conduct: e.target.value })}><option value="">—</option>{['Excellent', 'Very good', 'Good', 'Fair', 'Needs improvement'].map((c) => <option key={c}>{c}</option>)}</Select></Field>
            <Field label="Next term begins"><Input type="date" value={comments.next_term_begins} onChange={(e) => setComments({ ...comments, next_term_begins: e.target.value })} /></Field>
            <Button className="w-full" icon={<Save className="h-4 w-4" />} onClick={save} loading={saving}>Save comments</Button>
          </div>
        </Card>
      )}
    </div>
  );
}

function Broadsheet({ termId }: { termId: string }) {
  const { user } = useAuth();
  const [params] = useSearchParams();
  const classes = useApi<any>(`/classes${user?.role === 'teacher' && !hasCap(user, 'academics') ? '?mine=true' : ''}`);
  const [classId, setClassId] = useState(params.get('class') || '');
  useEffect(() => {
    if (!classId && classes.data?.classes?.length) setClassId(classes.data.classes[0].id);
  }, [classes.data, classId]);
  const { data, loading, error, reload } = useApi<any>(classId ? `/report-cards/class/${classId}${qs({ term_id: termId })}` : null);
  const className = classes.data?.classes.find((c: any) => c.id === classId)?.title || 'class';

  const exportCsv = () =>
    downloadCsv(`${className}-broadsheet.csv`, data.students.map((s: any) => ({
      position: s.position ?? '',
      admission_no: s.student_id,
      name: fullName(s),
      ...Object.fromEntries(data.subjects.map((sub: any) => [sub.code, s.scores[sub.id] ?? ''])),
      average: s.average ?? '',
      grade: s.grade ?? '',
    })));

  return (
    <div>
      <div className="no-print mb-4 flex flex-wrap gap-3">
        <Select value={classId} onChange={(e) => setClassId(e.target.value)} className="max-w-xs" aria-label="Class">
          {classes.data?.classes.map((c: any) => <option key={c.id} value={c.id}>{c.title}</option>)}
        </Select>
        <Button variant="secondary" icon={<Download className="h-4 w-4" />} onClick={exportCsv} disabled={!data?.students?.length}>Export CSV</Button>
      </div>
      <Card padded={false} className="print-sheet">
        {loading && !data ? <Loading /> : error ? <div className="p-5"><ErrorState message={error} onRetry={reload} /></div> : !data?.subjects.length ? <EmptyState title="No results for this class and term yet" /> : (
          <Table>
            <thead>
              <tr>
                <Th>Pos.</Th>
                <Th>Learner</Th>
                {data.subjects.map((s: any) => <Th key={s.id} align="center"><span title={s.name}>{s.code}</span></Th>)}
                <Th align="right">Average</Th>
                <Th align="center">Grade</Th>
              </tr>
            </thead>
            <tbody>
              {data.students.map((s: any) => (
                <Tr key={s.id}>
                  <Td className="font-semibold tabular-nums">{s.position ?? '—'}</Td>
                  <Td><Link to={`/app/reports?student=${s.id}`} className="font-medium text-ink hover:text-brand-700">{fullName(s)}</Link></Td>
                  {data.subjects.map((sub: any) => {
                    const v = s.scores[sub.id];
                    return <Td key={sub.id} align="center" className={cx('tabular-nums', v !== undefined && v < 40 && 'text-rose-700', v !== undefined && v >= 80 && 'font-semibold text-brand-700')}>{v ?? '—'}</Td>;
                  })}
                  <Td align="right" className="font-semibold">{s.average ?? '—'}</Td>
                  <Td align="center">{s.grade ? <Badge tone={['A', 'B'].includes(s.grade) ? 'green' : s.grade === 'C' ? 'blue' : s.grade === 'D' ? 'gold' : 'red'}>{s.grade}</Badge> : '—'}</Td>
                </Tr>
              ))}
              <tr className="bg-slate-50 font-semibold">
                <Td />
                <Td>Subject mean</Td>
                {data.subjects.map((sub: any) => <Td key={sub.id} align="center">{data.subject_means[sub.id] ?? '—'}</Td>)}
                <Td colSpan={2} />
              </tr>
            </tbody>
          </Table>
        )}
      </Card>
    </div>
  );
}
