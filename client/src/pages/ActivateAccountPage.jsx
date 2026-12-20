import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Card } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { activateSchoolAdmin } from '../api/schoolApplicationApi';

export function ActivateAccountPage() {
  const [params] = useSearchParams(); const navigate = useNavigate();
  const [token] = useState(() => params.get('token') || '');
  const [password, setPassword] = useState(''); const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState(''); const [done, setDone] = useState(false); const [busy, setBusy] = useState(false);
  useEffect(() => { if (params.has('token')) navigate('/activate', { replace: true }); }, [navigate, params]);
  async function submit(event) {
    event.preventDefault(); setBusy(true); setError('');
    try { await activateSchoolAdmin({ token, password, confirmPassword }); setDone(true); }
    catch (failure) { setError(failure?.response?.data?.message || 'Unable to activate this account. The link may be expired or already used.'); }
    finally { setBusy(false); }
  }
  return <main className="min-h-screen bg-background p-4 text-on-surface sm:p-8"><div className="mx-auto max-w-lg"><Card title="Activate School Admin account" subtitle="Choose a strong password to complete account activation.">{done ? <div role="status"><p>Your account is activated. Sign in to continue.</p><Link className="mt-3 inline-block text-primary underline" to="/login">Go to sign in</Link></div> : <form onSubmit={submit} className="space-y-4"><label className="block text-sm font-semibold">New password<input required minLength={12} type="password" autoComplete="new-password" className="mt-1 min-h-11 w-full rounded-lg border border-outline px-3 py-2" value={password} onChange={(e) => setPassword(e.target.value)} /></label><label className="block text-sm font-semibold">Confirm password<input required type="password" autoComplete="new-password" className="mt-1 min-h-11 w-full rounded-lg border border-outline px-3 py-2" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} /></label>{error && <p role="alert" className="text-sm text-error">{error}</p>}<Button type="submit" disabled={busy || !token}>{busy ? 'Activating…' : 'Set password and activate'}</Button></form>}</Card></div></main>;
}
