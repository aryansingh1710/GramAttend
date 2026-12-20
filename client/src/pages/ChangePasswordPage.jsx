import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { changePassword } from '../api/authApi';
import { useAuth } from '../context/AuthContext';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';

export function ChangePasswordPage() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event) {
    event.preventDefault(); setError('');
    if (newPassword !== confirmation) { setError('The new passwords do not match.'); return; }
    setBusy(true);
    try {
      await changePassword({ currentPassword, newPassword });
      await logout();
      navigate('/login', { replace: true, state: { notice: 'Password changed. Sign in with your new password.' } });
    } catch (requestError) {
      setError(requestError?.response?.data?.message || 'Unable to change your password.');
    } finally { setBusy(false); }
  }

  return <div className="mx-auto max-w-xl"><Card title="Change your password" subtitle={user?.mustChangePassword ? 'Set a new password before using GramAttend.' : 'Changing your password signs out this session.'}>
    {error && <p role="alert" className="mb-3 text-sm text-error">{error}</p>}
    <form onSubmit={submit} className="space-y-3">
      <label className="block text-sm">Current password<input required autoComplete="current-password" type="password" className="mt-1 w-full rounded-lg border border-outline-variant px-3 py-2" value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} /></label>
      <label className="block text-sm">New password<input required minLength={12} maxLength={72} autoComplete="new-password" type="password" className="mt-1 w-full rounded-lg border border-outline-variant px-3 py-2" value={newPassword} onChange={(event) => setNewPassword(event.target.value)} /><span className="mt-1 block text-xs text-on-surface-variant">12–72 characters with uppercase, lowercase, a number, and a symbol.</span></label>
      <label className="block text-sm">Confirm new password<input required minLength={12} maxLength={72} autoComplete="new-password" type="password" className="mt-1 w-full rounded-lg border border-outline-variant px-3 py-2" value={confirmation} onChange={(event) => setConfirmation(event.target.value)} /></label>
      <Button type="submit" disabled={busy}>{busy ? 'Saving…' : 'Change password'}</Button>
    </form>
  </Card></div>;
}
