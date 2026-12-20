import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Card } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { registerSchoolApplication } from '../api/schoolApplicationApi';

const initial = { schoolName: '', address: '', schoolContactEmail: '', schoolContactPhone: '', adminName: '', adminEmail: '', adminPhone: '' };
const fields = [
  ['schoolName', 'School name', 'text'], ['address', 'School address', 'text'],
  ['schoolContactEmail', 'School contact email', 'email'], ['schoolContactPhone', 'School contact phone', 'tel'],
  ['adminName', 'Initial School Admin name', 'text'], ['adminEmail', 'Initial School Admin email', 'email'],
  ['adminPhone', 'Initial School Admin phone', 'tel'],
];

export function SchoolRegistrationPage() {
  const [form, setForm] = useState(initial);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(event) {
    event.preventDefault(); setError(''); setBusy(true);
    try { await registerSchoolApplication(form); setSubmitted(true); }
    catch (failure) {
      setError(failure?.response?.status === 409
        ? 'If these details are eligible, check the initial administrator email for next steps.'
        : failure?.response?.data?.message || 'Unable to submit the application. Check your connection and try again.');
    }
    finally { setBusy(false); }
  }
  return <main className="min-h-screen bg-background p-4 text-on-surface sm:p-8"><div className="mx-auto max-w-2xl"><Card title="Register a school" subtitle="Submit school and initial administrator details for Super Admin review.">
    {submitted ? <div role="status" className="space-y-3"><p>If these details are eligible, check the initial administrator email for next steps. School Admin login remains unavailable until approval and a separate account activation.</p><Link className="text-primary underline" to="/application-status">Request or open email verification</Link></div> : <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
      {fields.map(([name, label, type]) => <label key={name} className="text-sm font-semibold">{label}<input required maxLength={name === 'address' ? 500 : name.includes('Name') || name === 'schoolName' ? 160 : 254} type={type} className="mt-1 min-h-11 w-full rounded-lg border border-outline px-3 py-2 font-normal" value={form[name]} onChange={(event) => setForm({ ...form, [name]: event.target.value })} /></label>)}
      {error && <p role="alert" className="sm:col-span-2 text-sm text-error">{error}</p>}
      <div className="flex flex-wrap items-center gap-4 sm:col-span-2"><Button type="submit" disabled={busy}>{busy ? 'Submitting…' : 'Submit application'}</Button><Link className="text-primary underline" to="/application-status">Check application status</Link></div>
    </form>}
  </Card></div></main>;
}
