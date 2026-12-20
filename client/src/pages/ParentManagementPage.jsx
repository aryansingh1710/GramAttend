import { useCallback, useEffect, useState } from 'react';
import { Card } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { getManagedParents, createParent, linkParentChild, unlinkParentChild, setParentStatus } from '../api/parentApi';
import { getManagedStudents } from '../api/studentApi';
import { getManagedClasses } from '../api/classApi';

export function ParentManagementPage() {
  const [parents, setParents] = useState([]);
  const [students, setStudents] = useState([]);
  const [classes, setClasses] = useState([]);
  const [form, setForm] = useState({ name: '', email: '', phone: '' });
  const [created, setCreated] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const reload = useCallback(async () => {
    const [parentRows, studentRows, classRows] = await Promise.all([getManagedParents(), getManagedStudents(), getManagedClasses()]);
    setParents(parentRows); setStudents(studentRows); setClasses(classRows);
  }, []);
  useEffect(() => { reload().catch((loadError) => setError(loadError?.response?.data?.message || 'Unable to load parent management.')); }, [reload]);

  async function submit(event) {
    event.preventDefault(); setBusy(true); setError(''); setCreated(null);
    try { setCreated(await createParent(form)); setForm({ name: '', email: '', phone: '' }); await reload(); }
    catch (loadError) { setError(loadError?.response?.data?.message || 'Unable to create parent account.'); }
    finally { setBusy(false); }
  }
  async function link(parentId, studentId) {
    setError('');
    try { await linkParentChild(parentId, studentId); await reload(); }
    catch (loadError) { setError(loadError?.response?.data?.message || 'Unable to link student.'); }
  }
  async function unlink(parentId, studentId) {
    setError('');
    try { await unlinkParentChild(parentId, studentId); await reload(); }
    catch (loadError) { setError(loadError?.response?.data?.message || 'Unable to unlink student.'); }
  }
  async function toggleParent(parent) {
    const nextActive = !parent.isActive;
    const action = nextActive ? 'reactivate' : 'deactivate';
    if (!window.confirm(`Are you sure you want to ${action} ${parent.name}'s account?`)) return;
    setBusy(true); setError('');
    try { await setParentStatus(parent.id, nextActive); await reload(); }
    catch (loadError) { setError(loadError?.response?.data?.message || `Unable to ${action} parent account.`); }
    finally { setBusy(false); }
  }

  const classNames = new Map(classes.map((item) => [item.id || item._id, `${item.name} ${item.section}`]));
  const linkedStudentIds = new Set(parents.flatMap((parent) => (parent.children || []).map((child) => child.id)));
  return <div className="space-y-5">
    <Card title="Create parent account" subtitle="New accounts must change their temporary password at first sign-in.">
      <form className="grid gap-3 sm:grid-cols-2" onSubmit={submit}>
        <label className="text-sm">Parent name<input required maxLength={120} className="mt-1 w-full rounded-lg border border-outline-variant px-3 py-2" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
        <label className="text-sm">Email<input type="email" className="mt-1 w-full rounded-lg border border-outline-variant px-3 py-2" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></label>
        <label className="text-sm">Phone<input type="tel" className="mt-1 w-full rounded-lg border border-outline-variant px-3 py-2" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></label>
        <div className="self-end"><Button type="submit" disabled={busy}>{busy ? 'Creating…' : 'Create parent'}</Button></div>
      </form>
      {created && <p role="status" className="mt-4 rounded-lg bg-success-container p-3 text-sm">Created {created.parent?.name}. Temporary password: <strong className="select-all">{created.temporaryPassword}</strong> — share it securely.</p>}
    </Card>
    <Card title="Parent accounts" subtitle="Each student may be linked to one active parent account; a parent may have multiple children.">
      {error && <p role="alert" className="mb-3 text-sm text-error">{error}</p>}
      <div className="space-y-4">{parents.map((parent) => {
        const options = students.filter((student) => !linkedStudentIds.has(student.id || student._id));
        return <article key={parent.id} className="rounded-lg border border-outline-variant p-4">
          <h2 className="font-semibold">{parent.name}</h2><p className="text-sm text-on-surface-variant">{parent.email || parent.phone}</p>
          <div className="my-2 flex items-center gap-3 text-sm"><span>{parent.isActive ? 'Active' : 'Inactive'}</span><Button size="sm" variant="secondary" disabled={busy} onClick={() => toggleParent(parent)}>{parent.isActive ? 'Deactivate' : 'Reactivate'}</Button></div>
          <ul className="my-3 space-y-1 text-sm">{(parent.children || []).map((child) => <li key={child.id} className="flex items-center justify-between gap-2">{child.name} · {child.className} {child.section}<Button size="sm" variant="secondary" onClick={() => unlink(parent.id, child.id)}>Unlink</Button></li>)}</ul>
          {parent.isActive && options.length > 0 && <label className="flex flex-wrap items-center gap-2 text-sm">Link student
            <select className="rounded-lg border border-outline-variant px-2 py-2" defaultValue="" onChange={(event) => { if (event.target.value) link(parent.id, event.target.value); event.target.value = ''; }}><option value="">Choose a student</option>{options.map((student) => <option key={student.id || student._id} value={student.id || student._id}>{student.name} · {classNames.get(student.classId) || student.className || 'Class'}</option>)}</select>
          </label>}
        </article>;
      })}{!parents.length && <p className="text-sm text-on-surface-variant">No parent accounts have been created.</p>}</div>
    </Card>
  </div>;
}
