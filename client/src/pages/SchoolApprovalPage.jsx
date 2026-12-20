import { useCallback, useEffect, useState } from 'react';
import { Card } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { decideSchoolApproval, getSchoolApprovals } from '../api/schoolApprovalApi';
import { decideSchoolApplication, getPendingSchoolApplications } from '../api/schoolApplicationApi';

export function SchoolApprovalPage() {
  const [status, setStatus] = useState('PENDING');
  const [schools, setSchools] = useState([]);
  const [applications, setApplications] = useState([]);
  const [reasonById, setReasonById] = useState({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const reload = useCallback(() => getSchoolApprovals(status).then(setSchools).catch((loadError) => setError(loadError?.response?.data?.message || 'Unable to load school applications.')), [status]);
  const reloadApplications = useCallback(() => getPendingSchoolApplications().then(setApplications).catch((loadError) => setError(loadError?.response?.data?.message || 'Unable to load pending applications.')), []);
  useEffect(() => { setError(''); reload(); reloadApplications(); }, [reload, reloadApplications]);

  async function decide(school, decision) {
    const reason = reasonById[school.id]?.trim() || '';
    if (decision === 'REJECTED' && !reason) { setError('Enter a reason before rejecting an application.'); return; }
    if (!window.confirm(`${decision === 'APPROVED' ? 'Approve' : 'Reject'} ${school.name}?`)) return;
    setBusy(school.id); setError('');
    try { await decideSchoolApproval(school.id, decision, reason); await reload(); }
    catch (loadError) { setError(loadError?.response?.data?.message || 'Unable to update this application.'); }
    finally { setBusy(''); }
  }

  async function decideApplication(application, decision) {
    const reason = reasonById[application.id]?.trim() || '';
    if (decision === 'REJECTED' && !reason) { setError('Enter a reason before rejecting an application.'); return; }
    if (!window.confirm(`${decision === 'APPROVED' ? 'Approve' : 'Reject'} ${application.school.name}?`)) return;
    setBusy(application.id); setError('');
    try { await decideSchoolApplication(application.id, decision, reason); await Promise.all([reload(), reloadApplications()]); }
    catch (loadError) { setError(loadError?.response?.data?.message || 'Unable to update this application.'); }
    finally { setBusy(''); }
  }

  return <div className="space-y-5"><Card title="School approval" subtitle="Review pending school applications. Decisions are recorded with the acting Super Admin.">
    <section className="mb-6"><h2 className="mb-3 text-lg font-semibold">Registration applications</h2><div className="space-y-3">{applications.map((application) => <article key={application.id} className="rounded-lg border border-outline-variant p-4">
      <div className="flex flex-wrap justify-between gap-2"><div><h3 className="font-semibold">{application.school.name}</h3><p className="text-sm text-on-surface-variant">{application.school.schoolCode} · Reference <span className="font-mono">{application.referenceId}</span></p><p className="text-sm">{application.school.address}</p><p className="text-sm">School: {application.school.contactEmail} · {application.school.contactPhone}</p><p className="text-sm">Initial admin: {application.initialAdmin.name} · {application.initialAdmin.email} · {application.initialAdmin.phone}</p></div><div className="text-right text-xs">Submitted {new Date(application.submittedAt).toLocaleDateString()}<p>Activation: {application.activationDeliveryStatus}</p></div></div>
      {application.submissionHistory?.length > 1 && <details className="mt-3 text-sm"><summary>Submission history ({application.submissionHistory.length})</summary><ol className="mt-2 list-inside list-decimal space-y-1">{application.submissionHistory.map((entry, index) => <li key={`${entry.submittedAt}-${index}`}>{new Date(entry.submittedAt).toLocaleString()} · {entry.school.name} · Admin {entry.initialAdmin.name}</li>)}</ol></details>}
      {application.reviewHistory?.length > 0 && <details className="mt-2 text-sm"><summary>Decision history ({application.reviewHistory.length})</summary><ol className="mt-2 list-inside list-decimal space-y-1">{application.reviewHistory.map((entry, index) => <li key={`${entry.actedAt}-${index}`}>{entry.decision} · {new Date(entry.actedAt).toLocaleString()}{entry.reason ? ` · ${entry.reason}` : ''}</li>)}</ol></details>}
      <div className="mt-4 flex flex-wrap items-end gap-2"><label className="min-w-56 flex-1 text-sm">Rejection reason<textarea maxLength={500} className="mt-1 w-full rounded-lg border border-outline-variant px-3 py-2" value={reasonById[application.id] || ''} onChange={(event) => setReasonById({ ...reasonById, [application.id]: event.target.value })} /></label><Button disabled={busy === application.id} onClick={() => decideApplication(application, 'APPROVED')}>Approve</Button><Button variant="secondary" disabled={busy === application.id} onClick={() => decideApplication(application, 'REJECTED')}>Reject</Button></div>
    </article>)}{applications.length === 0 && <p className="text-sm text-on-surface-variant">No pending registration applications.</p>}</div></section>
    <label className="text-sm">Show <select className="ml-2 rounded-lg border border-outline-variant px-3 py-2" value={status} onChange={(event) => setStatus(event.target.value)}><option>PENDING</option><option>APPROVED</option><option>REJECTED</option></select></label>
    {error && <p role="alert" className="my-3 text-sm text-error">{error}</p>}
    <div className="mt-4 space-y-3">{schools.filter((school) => status !== 'PENDING' || !applications.some((application) => application.school.schoolCode === school.schoolCode)).map((school) => <article key={school.id} className="rounded-lg border border-outline-variant p-4">
      <div className="flex flex-wrap justify-between gap-2"><div><h2 className="font-semibold">{school.name}</h2><p className="text-sm text-on-surface-variant">{school.schoolCode} · {school.contactEmail || school.contactPhone || 'No contact details'}</p>{school.address && <p className="mt-1 text-sm">{school.address}</p>}</div><span className="text-xs font-semibold">{school.approvalStatus}</span></div>
      {status === 'PENDING' && <div className="mt-4 flex flex-wrap items-end gap-2"><label className="min-w-56 flex-1 text-sm">Rejection reason<textarea maxLength={500} className="mt-1 w-full rounded-lg border border-outline-variant px-3 py-2" value={reasonById[school.id] || ''} onChange={(event) => setReasonById({ ...reasonById, [school.id]: event.target.value })} /></label><Button disabled={busy === school.id} onClick={() => decide(school, 'APPROVED')}>Approve</Button><Button variant="secondary" disabled={busy === school.id} onClick={() => decide(school, 'REJECTED')}>Reject</Button></div>}
    </article>)}{!schools.some((school) => status !== 'PENDING' || !applications.some((application) => application.school.schoolCode === school.schoolCode)) && <p className="py-5 text-sm text-on-surface-variant">No {status.toLowerCase()} schools found.</p>}</div>
  </Card></div>;
}
