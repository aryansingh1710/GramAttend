import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Card } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { verifyApplicantEmail } from '../api/schoolApplicationApi';

function fragmentToken() {
  if (typeof window === 'undefined') return '';
  return new URLSearchParams(window.location.hash.slice(1)).get('token') || '';
}

export function ApplicantEmailVerificationPage() {
  const navigate = useNavigate();
  const [token] = useState(fragmentToken);
  const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  useEffect(() => {
    if (typeof window !== 'undefined' && window.location.hash.includes('token=')) {
      window.history.replaceState(window.history.state, '', `${window.location.pathname}${window.location.search}`);
    }
  }, []);

  async function verify() {
    setBusy(true); setError('');
    try {
      const result = await verifyApplicantEmail(token);
      navigate('/application-status', { replace: true, state: { referenceId: result.referenceId } });
    } catch (failure) { setError(failure?.response?.data?.message || 'Verification link is invalid, expired, or already used. Request a new link.'); }
    finally { setBusy(false); }
  }

  return <main className="min-h-screen bg-background p-4 text-on-surface sm:p-8"><div className="mx-auto max-w-lg"><Card title="Verify applicant email" subtitle="This verifies access to application details only. It does not activate a School Admin account.">
    {error && <p role="alert" className="mb-4 text-sm text-error">{error}</p>}
    {token ? <Button type="button" disabled={busy} onClick={verify}>{busy ? 'Verifying…' : 'Verify email and view application'}</Button> : <p role="alert" className="text-sm text-error">The verification token is missing. Request a new verification link.</p>}
    <Link className="mt-5 block text-primary underline" to="/application-status">Request a new link or return to application status</Link>
  </Card></div></main>;
}
