import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Card } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import {
  getApplicantSession, getSchoolApplicationStatus, requestApplicantVerification,
  resendSchoolActivation, resubmitSchoolApplication, revokeApplicantSession,
} from '../api/schoolApplicationApi';

const correctedFields = [
  ['schoolName', 'School name'], ['address', 'School address'], ['schoolContactEmail', 'School contact email'],
  ['schoolContactPhone', 'School contact phone'], ['adminName', 'Initial admin name'], ['adminPhone', 'Initial admin phone'],
];

export function ApplicationStatusPage() {
  const [referenceId, setReferenceId] = useState(''); const [email, setEmail] = useState('');
  const [application, setApplication] = useState(null); const [corrections, setCorrections] = useState(null);
  const [hasSession, setHasSession] = useState(Boolean(getApplicantSession()));
  const [error, setError] = useState(''); const [notice, setNotice] = useState(''); const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!hasSession) return undefined;
    let active = true;
    setBusy(true);
    getSchoolApplicationStatus()
      .then((result) => { if (active) { setApplication(result); setCorrections(result.status === 'REJECTED' ? { ...result.editableApplication } : null); } })
      .catch((failure) => { if (active) { setHasSession(Boolean(getApplicantSession())); setApplication(null); setCorrections(null); setError(failure?.response?.data?.message || 'Your applicant session expired. Request a new verification link.'); } })
      .finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, [hasSession]);

  async function requestVerification(event) {
    event.preventDefault(); setError(''); setNotice(''); setBusy(true);
    try {
      await requestApplicantVerification(referenceId, email);
      setNotice('If the details match, use the registered initial administrator email to continue verification.');
    } catch (failure) { setError(failure?.response?.data?.message || 'Unable to request email verification.'); }
    finally { setBusy(false); }
  }

  async function resubmit(event) {
    event.preventDefault(); setBusy(true); setError(''); setNotice('');
    try {
      const result = await resubmitSchoolApplication(corrections);
      setApplication({ ...application, status: result.application.status }); setCorrections(null);
      setNotice('Your corrected application was resubmitted for review.');
    } catch (failure) {
      if (failure?.response?.status === 401) { setHasSession(false); setApplication(null); }
      setError(failure?.response?.data?.message || 'Unable to resubmit the application.');
    } finally { setBusy(false); }
  }

  async function resendActivation() {
    setBusy(true); setError(''); setNotice('');
    try { const result = await resendSchoolActivation(); setNotice(result.message); }
    catch (failure) {
      if (failure?.response?.status === 401) { setHasSession(false); setApplication(null); }
      setError(failure?.response?.data?.message || 'Unable to request an activation email.');
    } finally { setBusy(false); }
  }

  async function endApplicantSession() {
    setBusy(true); setError('');
    try { await revokeApplicantSession(); setHasSession(false); setApplication(null); setCorrections(null); setNotice('Applicant verification session ended. Request another email link to check status again.'); }
    catch (failure) { setError(failure?.response?.data?.message || 'Unable to end the applicant session.'); }
    finally { setBusy(false); }
  }

  return <main className="min-h-screen bg-background p-4 text-on-surface sm:p-8"><div className="mx-auto max-w-2xl"><Card title="Check application status" subtitle={hasSession ? 'Your email is verified for this application.' : 'Verify the initial administrator email before viewing application details.'}>
    {!hasSession && <form onSubmit={requestVerification} className="grid gap-3 sm:grid-cols-2"><label className="text-sm font-semibold">Application reference<input required maxLength={10} className="mt-1 min-h-11 w-full rounded-lg border border-outline px-3 py-2 font-mono font-normal" value={referenceId} onChange={(e) => setReferenceId(e.target.value.toUpperCase())} /></label><label className="text-sm font-semibold">Registered initial administrator email<input required type="email" autoComplete="email" className="mt-1 min-h-11 w-full rounded-lg border border-outline px-3 py-2 font-normal" value={email} onChange={(e) => setEmail(e.target.value)} /></label><div className="sm:col-span-2"><Button type="submit" disabled={busy}>{busy ? 'Requesting…' : 'Send verification link'}</Button></div></form>}
    {busy && hasSession && <p role="status" className="mt-4 text-sm">Loading application details…</p>}
    {error && <p role="alert" className="mt-4 text-sm text-error">{error}</p>}{notice && <p role="status" className="mt-4 text-sm">{notice}</p>}
    {application && <section className="mt-5 rounded-lg border border-outline-variant p-4"><h2 className="font-semibold">Application {application.status}</h2><p className="text-sm">Reference: <span className="font-mono">{application.referenceId}</span></p>{application.rejectionReason && <p className="mt-2 text-sm text-error">Reason: {application.rejectionReason}</p>}{application.activation && <><p className="mt-2 text-sm">{application.activation}</p>{application.status === 'APPROVED' && <Button className="mt-3" variant="secondary" disabled={busy} onClick={resendActivation}>Request activation email</Button>}</>}</section>}
    {corrections && <form onSubmit={resubmit} className="mt-5 grid gap-3 rounded-lg border border-outline-variant p-4 sm:grid-cols-2"><h2 className="font-semibold sm:col-span-2">Correct and resubmit</h2>{correctedFields.map(([name, label]) => <label key={name} className="text-sm font-semibold">{label}<input required maxLength={name === 'address' ? 500 : 254} type={name.toLowerCase().includes('email') ? 'email' : 'text'} className="mt-1 min-h-11 w-full rounded-lg border border-outline px-3 py-2 font-normal" value={corrections[name] || ''} onChange={(e) => setCorrections({ ...corrections, [name]: e.target.value })} /></label>)}<div className="sm:col-span-2"><Button type="submit" disabled={busy}>{busy ? 'Submitting…' : 'Resubmit application'}</Button></div></form>}
    {hasSession && <Button className="mt-4" type="button" variant="secondary" disabled={busy} onClick={endApplicantSession}>End applicant session</Button>}
    <Link className="mt-5 inline-block text-primary underline" to="/login">Return to sign in</Link>
  </Card></div></main>;
}
