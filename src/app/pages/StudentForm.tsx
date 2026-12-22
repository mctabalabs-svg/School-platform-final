import { FormEvent, useState } from 'react';
import { api } from '../../lib/api';
import { useApi } from '../../lib/useApi';
import { Button, Checkbox, Field, Input, Modal, Notice, Select, Textarea, useToast } from '../../ui';
import { GuardianNotices } from '../InviteShare';

const EMPTY = {
  first_name: '',
  middle_name: '',
  last_name: '',
  gender: '',
  date_of_birth: '',
  class_id: '',
  student_id: '',
  admission_date: '',
  upi_number: '',
  birth_certificate_no: '',
  nationality: 'Kenyan',
  religion: '',
  previous_school: '',
  address: '',
  boarding_status: 'day',
  dormitory_id: '',
  transport_route_id: '',
  transport_stop: '',
  blood_group: '',
  allergies: '',
  medical_notes: '',
  status: 'active',
};

const toDate = (v: any) => (v ? String(v).slice(0, 10) : '');

export function StudentFormModal({ open, onClose, onSaved, student }: { open: boolean; onClose: () => void; onSaved: (id: string) => void; student?: any }) {
  const editing = Boolean(student?.id);
  const toast = useToast();
  const classes = useApi<any>(open ? '/classes' : null);
  const routes = useApi<any>(open ? '/transport-routes' : null);
  const dorms = useApi<any>(open ? '/dormitories' : null);
  const [form, setForm] = useState<Record<string, string>>(() =>
    editing
      ? Object.fromEntries(Object.keys(EMPTY).map((k) => [k, k.includes('date') ? toDate(student[k]) : student[k] ?? (EMPTY as any)[k]]))
      : { ...EMPTY }
  );
  const [guardian, setGuardian] = useState({ first_name: '', last_name: '', phone: '', email: '', relationship: 'Mother' });
  const [section, setSection] = useState<'basic' | 'more' | 'health'>('basic');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notifyGuardians, setNotifyGuardians] = useState(true);
  const [enrolled, setEnrolled] = useState<{ id: string; notices: any[] } | null>(null);
  const set = (k: string) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const setG = (k: keyof typeof guardian) => (e: { target: { value: string } }) => setGuardian((g) => ({ ...g, [k]: e.target.value }));
  const hasGuardian = Boolean(guardian.first_name || guardian.phone);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setSaving(true);
    try {
      const payload: Record<string, any> = { ...form };
      if (!editing) {
        delete payload.status;
        if (hasGuardian) payload.guardian = guardian;
        payload.notify_guardians = notifyGuardians;
      }
      const result = editing ? await api.patch(`/students/${student.id}`, payload) : await api.post('/students', payload);
      toast(editing ? 'Student record updated' : `${form.first_name} has been enrolled`);
      if (!editing && result.guardians?.length) setEnrolled({ id: result.student.id, notices: result.guardians });
      else onSaved(result.student.id);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  if (enrolled) {
    return (
      <Modal
        open
        onClose={() => onSaved(enrolled.id)}
        title={`${form.first_name} is enrolled`}
        description="Here’s how the family was notified."
        footer={<Button onClick={() => onSaved(enrolled.id)}>Open student profile</Button>}
      >
        <GuardianNotices notices={enrolled.notices} />
      </Modal>
    );
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={editing ? `Edit ${student.first_name} ${student.last_name}` : 'Enrol a new student'}
      description={editing ? undefined : 'Only the name is required — you can complete the rest later.'}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="student-form" loading={saving}>
            {editing ? 'Save changes' : 'Enrol student'}
          </Button>
        </>
      }
    >
      <div className="mb-5 flex gap-1 rounded-lg bg-slate-100 p-1 text-sm">
        {([
          ['basic', 'Essentials'],
          ['more', 'Records & logistics'],
          ['health', 'Health'],
        ] as const).map(([id, label]) => (
          <button key={id} type="button" onClick={() => setSection(id)} className={`flex-1 rounded-md px-3 py-1.5 font-medium ${section === id ? 'bg-white text-ink shadow-sm' : 'text-muted'}`}>
            {label}
          </button>
        ))}
      </div>
      <form id="student-form" onSubmit={submit} className="space-y-5">
        {section === 'basic' && (
          <>
            <div className="grid gap-4 sm:grid-cols-3">
              <Field label="First name" required>
                <Input value={form.first_name} onChange={set('first_name')} required />
              </Field>
              <Field label="Middle name">
                <Input value={form.middle_name} onChange={set('middle_name')} />
              </Field>
              <Field label="Last name" required>
                <Input value={form.last_name} onChange={set('last_name')} required />
              </Field>
              <Field label="Gender">
                <Select value={form.gender} onChange={set('gender')}>
                  <option value="">—</option>
                  <option value="female">Female</option>
                  <option value="male">Male</option>
                </Select>
              </Field>
              <Field label="Date of birth">
                <Input type="date" value={form.date_of_birth} onChange={set('date_of_birth')} max={new Date().toISOString().slice(0, 10)} />
              </Field>
              <Field label="Class">
                <Select value={form.class_id} onChange={set('class_id')}>
                  <option value="">Not yet placed</option>
                  {classes.data?.classes.map((c: any) => (
                    <option key={c.id} value={c.id}>
                      {c.title}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Admission number" hint={editing ? undefined : 'Leave blank to generate'}>
                <Input value={form.student_id} onChange={set('student_id')} />
              </Field>
              <Field label="Admission date">
                <Input type="date" value={form.admission_date} onChange={set('admission_date')} />
              </Field>
              {editing && (
                <Field label="Status">
                  <Select value={form.status} onChange={set('status')}>
                    {['active', 'suspended', 'transferred', 'graduated', 'withdrawn'].map((s) => (
                      <option key={s} value={s}>
                        {s[0].toUpperCase() + s.slice(1)}
                      </option>
                    ))}
                  </Select>
                </Field>
              )}
            </div>
            {!editing && (
              <div className="rounded-xl border border-line bg-paper p-4">
                <p className="mb-3 text-sm font-semibold text-ink">Primary parent or guardian</p>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="First name">
                    <Input value={guardian.first_name} onChange={setG('first_name')} />
                  </Field>
                  <Field label="Last name">
                    <Input value={guardian.last_name} onChange={setG('last_name')} />
                  </Field>
                  <Field label="Phone" hint="Siblings who share a phone number are linked to the same guardian.">
                    <Input type="tel" value={guardian.phone} onChange={setG('phone')} placeholder="+254 7…" />
                  </Field>
                  <Field label="Relationship">
                    <Select value={guardian.relationship} onChange={setG('relationship')}>
                      {['Mother', 'Father', 'Guardian', 'Grandparent', 'Sponsor', 'Other'].map((r) => (
                        <option key={r}>{r}</option>
                      ))}
                    </Select>
                  </Field>
                  <Field label="Email" className="sm:col-span-2" hint="Optional — parents can also sign in with their phone number.">
                    <Input type="email" value={guardian.email} onChange={setG('email')} />
                  </Field>
                </div>
                <div className="mt-4 border-t border-line pt-4">
                  <Checkbox
                    label="Invite this parent to the parent portal"
                    description="They’ll get an SMS (and email) with a personal link to see fees, results and attendance and pay by M-Pesa."
                    checked={notifyGuardians && hasGuardian}
                    onChange={setNotifyGuardians}
                  />
                </div>
              </div>
            )}
          </>
        )}
        {section === 'more' && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="UPI / NEMIS number">
              <Input value={form.upi_number} onChange={set('upi_number')} />
            </Field>
            <Field label="Birth certificate number">
              <Input value={form.birth_certificate_no} onChange={set('birth_certificate_no')} />
            </Field>
            <Field label="Nationality">
              <Input value={form.nationality} onChange={set('nationality')} />
            </Field>
            <Field label="Religion">
              <Input value={form.religion} onChange={set('religion')} />
            </Field>
            <Field label="Previous school" className="sm:col-span-2">
              <Input value={form.previous_school} onChange={set('previous_school')} />
            </Field>
            <Field label="Home address" className="sm:col-span-2">
              <Textarea value={form.address} onChange={set('address')} />
            </Field>
            <Field label="Day or boarding">
              <Select value={form.boarding_status} onChange={set('boarding_status')}>
                <option value="day">Day scholar</option>
                <option value="boarder">Boarder</option>
              </Select>
            </Field>
            <Field label="Dormitory">
              <Select value={form.dormitory_id} onChange={set('dormitory_id')} disabled={form.boarding_status !== 'boarder'}>
                <option value="">—</option>
                {dorms.data?.items.map((d: any) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Transport route">
              <Select value={form.transport_route_id} onChange={set('transport_route_id')}>
                <option value="">Doesn’t use school transport</option>
                {routes.data?.items.map((r: any) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Pick-up stop">
              <Input value={form.transport_stop} onChange={set('transport_stop')} disabled={!form.transport_route_id} />
            </Field>
          </div>
        )}
        {section === 'health' && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Blood group">
              <Select value={form.blood_group} onChange={set('blood_group')}>
                <option value="">Unknown</option>
                {['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'].map((b) => (
                  <option key={b}>{b}</option>
                ))}
              </Select>
            </Field>
            <Field label="Allergies">
              <Input value={form.allergies} onChange={set('allergies')} placeholder="e.g. peanuts, penicillin" />
            </Field>
            <Field label="Medical notes" className="sm:col-span-2" hint="Visible to leadership, class teachers and the school nurse.">
              <Textarea value={form.medical_notes} onChange={set('medical_notes')} placeholder="Conditions, medication, special needs…" />
            </Field>
          </div>
        )}
        {error && <Notice tone="error">{error}</Notice>}
      </form>
    </Modal>
  );
}
