import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowUpRight, Download, GraduationCap, Plus, Upload, Users } from 'lucide-react';
import { can, useAuth } from '../../lib/auth';
import { api, qs } from '../../lib/api';
import { useApi, useDebounced } from '../../lib/useApi';
import { downloadCsv, formatMoney, fullName, parseCsv, titleCase } from '../../lib/format';
import {
  Avatar,
  Badge,
  Button,
  Card,
  Checkbox,
  EmptyState,
  ErrorState,
  Field,
  Loading,
  Modal,
  Notice,
  PageHeader,
  SearchInput,
  Select,
  Table,
  Td,
  Th,
  Tr,
  statusTone,
  useToast,
} from '../../ui';
import { StudentFormModal } from './StudentForm';

export default function Students() {
  const { user, settings } = useAuth();
  const navigate = useNavigate();
  const isParent = user?.role === 'parent';
  const canManage = can(user, 'leadership');
  const [search, setSearch] = useState('');
  const [classId, setClassId] = useState('');
  const [status, setStatus] = useState('active');
  const [gender, setGender] = useState('');
  const [boarding, setBoarding] = useState('');
  const [adding, setAdding] = useState(false);
  const [importing, setImporting] = useState(false);
  const [promoting, setPromoting] = useState(false);
  const debounced = useDebounced(search);
  const classes = useApi<any>(isParent ? null : '/classes');
  const path = `/students${qs({ search: debounced, class_id: classId, status, gender, boarding_status: boarding, limit: 500 })}`;
  const { data, loading, error, reload } = useApi<any>(path);
  const showBalance = data?.students?.[0] && 'balance' in data.students[0];

  const exportCsv = () =>
    downloadCsv(
      'students.csv',
      (data?.students || []).map((s: any) => ({
        admission_no: s.student_id,
        first_name: s.first_name,
        last_name: s.last_name,
        gender: s.gender,
        class: s.class_name,
        status: s.status,
        boarding: s.boarding_status,
        guardian: s.guardian_name,
        guardian_phone: s.guardian_phone,
        ...(showBalance ? { balance: s.balance } : {}),
      }))
    );

  return (
    <div>
      <PageHeader
        title={isParent ? 'My children' : 'Students'}
        description={isParent ? 'Your children enrolled at the school.' : `${data?.total ?? '…'} ${status === 'all' ? '' : status} learners`}
        actions={
          canManage && (
            <>
              <Button variant="secondary" icon={<Download className="h-4 w-4" />} onClick={exportCsv} disabled={!data?.students?.length}>
                Export
              </Button>
              <Button variant="secondary" icon={<ArrowUpRight className="h-4 w-4" />} onClick={() => setPromoting(true)}>
                Promote
              </Button>
              <Button variant="secondary" icon={<Upload className="h-4 w-4" />} onClick={() => setImporting(true)}>
                Import
              </Button>
              <Button icon={<Plus className="h-4 w-4" />} onClick={() => setAdding(true)}>
                Add student
              </Button>
            </>
          )
        }
      />

      {!isParent && (
        <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_180px_150px_140px_140px]">
          <SearchInput value={search} onChange={setSearch} placeholder="Search by name, admission or UPI number" />
          <Select value={classId} onChange={(e) => setClassId(e.target.value)} aria-label="Class">
            <option value="">All classes</option>
            {classes.data?.classes.map((c: any) => (
              <option key={c.id} value={c.id}>
                {c.title}
              </option>
            ))}
          </Select>
          <Select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status">
            {['active', 'suspended', 'transferred', 'graduated', 'withdrawn', 'all'].map((s) => (
              <option key={s} value={s}>
                {s === 'all' ? 'Any status' : titleCase(s)}
              </option>
            ))}
          </Select>
          <Select value={gender} onChange={(e) => setGender(e.target.value)} aria-label="Gender">
            <option value="">Any gender</option>
            <option value="female">Girls</option>
            <option value="male">Boys</option>
          </Select>
          <Select value={boarding} onChange={(e) => setBoarding(e.target.value)} aria-label="Boarding">
            <option value="">Day & boarding</option>
            <option value="day">Day scholars</option>
            <option value="boarder">Boarders</option>
          </Select>
        </div>
      )}

      <Card padded={false}>
        {loading && !data ? (
          <Loading />
        ) : error ? (
          <div className="p-5">
            <ErrorState message={error} onRetry={reload} />
          </div>
        ) : !data?.students?.length ? (
          <EmptyState
            icon={<GraduationCap className="h-5 w-5" />}
            title={debounced || classId ? 'No students match these filters' : 'No students yet'}
            description={canManage && !debounced ? 'Add learners one at a time or import your existing register from a spreadsheet.' : undefined}
            action={
              canManage && !debounced ? (
                <div className="flex gap-2">
                  <Button variant="secondary" onClick={() => setImporting(true)}>
                    Import CSV
                  </Button>
                  <Button onClick={() => setAdding(true)}>Add student</Button>
                </div>
              ) : undefined
            }
          />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Student</Th>
                <Th>Admission no.</Th>
                <Th>Class</Th>
                <Th>Guardian</Th>
                <Th>Status</Th>
                {showBalance && <Th align="right">Balance</Th>}
              </tr>
            </thead>
            <tbody>
              {data.students.map((s: any) => (
                <Tr key={s.id} onClick={() => navigate(`/app/students/${s.id}`)}>
                  <Td>
                    <div className="flex items-center gap-3">
                      <Avatar name={fullName(s)} src={s.avatar_url} size={34} />
                      <div className="min-w-0">
                        <Link to={`/app/students/${s.id}`} className="block truncate font-medium text-ink hover:text-brand-700" onClick={(e) => e.stopPropagation()}>
                          {fullName(s)}
                        </Link>
                        <span className="text-xs text-muted">
                          {titleCase(s.gender) || '—'}
                          {s.boarding_status === 'boarder' && ' · Boarder'}
                        </span>
                      </div>
                    </div>
                  </Td>
                  <Td className="tabular-nums text-muted">{s.student_id}</Td>
                  <Td>{s.class_name || <span className="text-muted">Unassigned</span>}</Td>
                  <Td>
                    <span className="block truncate">{s.guardian_name || '—'}</span>
                    <span className="text-xs text-muted">{s.guardian_phone}</span>
                  </Td>
                  <Td>
                    <Badge tone={statusTone(s.status)}>{titleCase(s.status)}</Badge>
                  </Td>
                  {showBalance && (
                    <Td align="right" className={Number(s.balance) > 0 ? 'font-semibold text-rose-700' : 'text-muted'}>
                      {formatMoney(s.balance, settings.currency)}
                    </Td>
                  )}
                </Tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>

      {adding && <StudentFormModal open onClose={() => setAdding(false)} onSaved={(id) => navigate(`/app/students/${id}`)} />}
      {importing && <ImportModal onClose={() => setImporting(false)} onDone={reload} />}
      {promoting && <PromoteModal classes={classes.data?.classes || []} onClose={() => setPromoting(false)} onDone={reload} />}
    </div>
  );
}

const TEMPLATE = 'first_name,last_name,gender,date_of_birth,class,upi_number,guardian_name,guardian_phone,guardian_email,guardian_relationship\nAmani,Kamau,female,2013-04-12,Grade 7 East,UPI123456,Grace Kamau,+254712345678,grace@example.com,Mother\n';

function ImportModal({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [rows, setRows] = useState<Array<Record<string, string>>>([]);
  const [fileName, setFileName] = useState('');
  const [result, setResult] = useState<{ created: number; errors: Array<{ row: number; error: string }> } | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const onFile = async (file: File) => {
    setResult(null);
    setError('');
    setFileName(file.name);
    const parsed = parseCsv(await file.text());
    if (!parsed.length) setError('We couldn’t find any rows. Make sure the first line contains the column headings.');
    else if (!('first_name' in parsed[0]) || !('last_name' in parsed[0])) setError('The file needs first_name and last_name columns. Download the template to see the format.');
    setRows(parsed);
  };

  const submit = async () => {
    setSaving(true);
    try {
      const data = await api.post('/students/import', { rows });
      setResult(data);
      if (data.created) {
        toast(`${data.created} students imported`);
        onDone();
      }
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
      size="lg"
      title="Import students from a spreadsheet"
      description="Export your register from Excel or Google Sheets as CSV, then upload it here."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {result ? 'Close' : 'Cancel'}
          </Button>
          {!result && (
            <Button onClick={submit} loading={saving} disabled={!rows.length || Boolean(error)}>
              Import {rows.length || ''} students
            </Button>
          )}
        </>
      }
    >
      <div className="space-y-4">
        <Notice tone="info">
          Required columns: <strong>first_name</strong>, <strong>last_name</strong>. Optional: gender, date_of_birth (YYYY-MM-DD), class (exact class name), upi_number,
          guardian_name, guardian_phone, guardian_email, guardian_relationship.{' '}
          <button
            type="button"
            className="font-semibold underline"
            onClick={() => {
              const blob = new Blob([TEMPLATE], { type: 'text/csv' });
              const a = document.createElement('a');
              a.href = URL.createObjectURL(blob);
              a.download = 'student-import-template.csv';
              a.click();
            }}
          >
            Download template
          </button>
        </Notice>
        <label className="flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-line bg-paper px-6 py-10 text-center hover:border-brand-300">
          <Upload className="h-6 w-6 text-brand-600" />
          <span className="mt-2 text-sm font-semibold text-ink">{fileName || 'Choose a CSV file'}</span>
          <span className="text-xs text-muted">{rows.length ? `${rows.length} rows found` : 'Up to 1,000 students per file'}</span>
          <input type="file" accept=".csv,text/csv" className="sr-only" onChange={(e) => e.target.files?.[0] && void onFile(e.target.files[0])} />
        </label>
        {rows.length > 0 && !result && (
          <div className="max-h-48 overflow-auto rounded-xl border border-line text-xs">
            <table className="w-full">
              <thead className="bg-slate-50">
                <tr>
                  {Object.keys(rows[0]).slice(0, 6).map((h) => (
                    <th key={h} className="px-3 py-2 text-left font-semibold text-muted">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.slice(0, 5).map((r, i) => (
                  <tr key={i} className="border-t border-line">
                    {Object.keys(rows[0]).slice(0, 6).map((h) => (
                      <td key={h} className="px-3 py-1.5">
                        {r[h]}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {error && <Notice tone="error">{error}</Notice>}
        {result && (
          <>
            <Notice tone={result.errors.length ? 'warning' : 'success'}>
              {result.created} students imported{result.errors.length ? `, ${result.errors.length} rows need attention.` : '.'}
            </Notice>
            {result.errors.length > 0 && (
              <ul className="max-h-48 space-y-1 overflow-auto rounded-xl border border-line p-3 text-xs">
                {result.errors.map((e) => (
                  <li key={e.row}>
                    <strong>Row {e.row + 1}:</strong> {e.error}
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}

function PromoteModal({ classes, onClose, onDone }: { classes: any[]; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [graduate, setGraduate] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const fromClass = useMemo(() => classes.find((c) => c.id === from), [classes, from]);

  const submit = async () => {
    setSaving(true);
    setError('');
    try {
      const data = await api.post('/students/promote', { from_class_id: from, to_class_id: graduate ? undefined : to, graduate });
      toast(graduate ? `${data.moved} students marked as graduated` : `${data.moved} students moved`);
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
      title="Promote a class"
      description="Move every active learner in one class to the next, or mark a final-year class as graduated."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={submit} loading={saving} disabled={!from || (!graduate && !to) || from === to}>
            {graduate ? 'Mark as graduated' : 'Promote learners'}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="From class">
          <Select value={from} onChange={(e) => setFrom(e.target.value)}>
            <option value="">Choose a class</option>
            {classes.map((c) => (
              <option key={c.id} value={c.id}>
                {c.title} ({c.student_count})
              </option>
            ))}
          </Select>
        </Field>
        <Checkbox label="This is a final-year class — graduate these learners" checked={graduate} onChange={setGraduate} />
        {!graduate && (
          <Field label="To class">
            <Select value={to} onChange={(e) => setTo(e.target.value)}>
              <option value="">Choose a class</option>
              {classes
                .filter((c) => c.id !== from)
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.title}
                  </option>
                ))}
            </Select>
          </Field>
        )}
        {fromClass && (
          <Notice tone="info">
            <Users className="mr-1 inline h-4 w-4" />
            {fromClass.student_count} learners in {fromClass.title} will be {graduate ? 'marked as graduated' : 'moved'}. Their marks, attendance and fee history stay with them.
          </Notice>
        )}
        {error && <Notice tone="error">{error}</Notice>}
      </div>
    </Modal>
  );
}
