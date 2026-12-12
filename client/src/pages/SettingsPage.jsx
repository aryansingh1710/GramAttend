import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Card } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { StatusBadge } from '../components/ui/StatusBadge';
import { useAuth } from '../context/AuthContext';
import { getAttendanceForUserAndSchool, SYNC_STATUSES } from '../db/indexedDb';

function formatTime(value) {
  if (!value || !Number.isFinite(Date.parse(value))) return 'Not available yet';
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short',
  }).format(new Date(value));
}

function formatBytes(value) {
  if (!Number.isFinite(value) || value < 0) return 'Not available';
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
  return `${(value / (1024 * 1024)).toFixed(1)} MB`;
}

function Detail({ label, value }) {
  return (
    <div className="flex flex-col gap-1 border-b border-on-surface/10 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
      <dt className="text-sm text-on-surface/70">{label}</dt>
      <dd className="break-all text-sm font-semibold sm:text-right">{value || 'Not provided'}</dd>
    </div>
  );
}

export function SettingsPage() {
  const { user } = useAuth();
  const [records, setRecords] = useState([]);
  const [storageEstimate, setStorageEstimate] = useState(null);
  const [storageAvailable, setStorageAvailable] = useState(null);
  const [persistentStorage, setPersistentStorage] = useState(null);
  const [online, setOnline] = useState(() => typeof navigator === 'undefined' || navigator.onLine);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);

  const loadSettings = useCallback(async () => {
    if (user?.role === 'SUPER_ADMIN' && user?.id) {
      setRecords([]);
      setStorageAvailable(null);
      setStorageEstimate(null);
      setPersistentStorage(null);
      setError('');
      setLoading(false);
      return;
    }
    if (!user?.id || !user?.schoolId) {
      setError('Your signed-in account details are unavailable. Please sign in again.');
      setLoading(false);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const savedRecords = await getAttendanceForUserAndSchool(user.id, user.schoolId);
      setRecords(savedRecords);
      setStorageAvailable(true);
      const estimate = await navigator.storage?.estimate?.().catch(() => null);
      setStorageEstimate(estimate || null);
      const isPersistent = await navigator.storage?.persisted?.().catch(() => null);
      setPersistentStorage(typeof isPersistent === 'boolean' ? isPersistent : null);
    } catch (loadError) {
      setStorageAvailable(false);
      setError(loadError?.message || 'Unable to read attendance storage on this device.');
    } finally {
      setLoading(false);
    }
  }, [user?.id, user?.schoolId, user?.role, attempt]);

  useEffect(() => {
    loadSettings();
  }, [loadSettings]);

  useEffect(() => {
    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const pending = records.filter((record) => [
    SYNC_STATUSES.PENDING,
    SYNC_STATUSES.SYNCING,
    SYNC_STATUSES.FAILED_RETRYABLE,
  ].includes(record.syncStatus)).length;
  const permanentFailures = records.filter((record) => record.syncStatus === SYNC_STATUSES.FAILED_PERMANENT).length;
  const unsynced = records.filter((record) => record.syncStatus !== SYNC_STATUSES.SYNCED).length;
  const lastSync = records
    .filter((record) => record.syncStatus === SYNC_STATUSES.SYNCED && record.syncedAt)
    .map((record) => record.syncedAt)
    .sort()
    .at(-1);

  return (
    <div className="space-y-6">
      <Card title="Account" subtitle="Your signed-in GramAttend account details.">
        <dl>
          <Detail label="Name" value={user?.name} />
          <Detail label="Email" value={user?.email} />
          <Detail label="Phone" value={user?.phone} />
          <Detail label="Role" value={user?.role === 'SUPER_ADMIN' ? 'Super Admin' : user?.role === 'ADMIN' ? 'School Admin' : user?.role === 'TEACHER' ? 'Teacher' : user?.role} />
          <Detail label="School ID" value={user?.schoolId || (user?.role === 'SUPER_ADMIN' ? 'Platform-wide account' : undefined)} />
        </dl>
      </Card>

      {user?.role === 'SUPER_ADMIN' ? (
        <Card title="Platform account" subtitle="This account has platform-wide access and is not assigned to a school's local attendance store." />
      ) : <Card title="This device" subtitle="Attendance is saved in this browser so marking can continue offline.">
        <div className="mb-4 flex flex-wrap gap-2">
          <StatusBadge status={online ? 'online' : 'offline'} />
          <StatusBadge status={storageAvailable ? 'synced' : storageAvailable === false ? 'failed' : 'neutral'} label={storageAvailable ? 'Local storage available' : storageAvailable === false ? 'Storage unavailable' : 'Checking storage'} />
        </div>
        {error && (
          <div role="alert" className="mb-4 rounded-lg border border-error/30 bg-error/10 px-3.5 py-2.5 text-sm text-error">
            <p>{error}</p>
            <Button size="sm" variant="secondary" className="mt-2" onClick={() => setAttempt((value) => value + 1)}>Check again</Button>
          </div>
        )}
        {!loading && !error && unsynced > 0 && (
          <p role="alert" className="mb-4 rounded-lg border border-warning/35 bg-warning/10 px-3.5 py-3 text-sm text-on-surface">
            {unsynced} attendance record{unsynced === 1 ? '' : 's'} {unsynced === 1 ? 'is' : 'are'} stored only on this device until the server confirms them. Do not clear browser data or uninstall this app while any records remain unsynced.
          </p>
        )}
        {loading ? <p role="status" className="py-3 text-sm text-on-surface/70">Checking device storage...</p> : !error && (
          <dl>
            <Detail label="Attendance records on this device" value={records.length} />
            <Detail label="Waiting to sync or retry" value={pending} />
            <Detail label="Failed permanently" value={permanentFailures} />
            <Detail label="Last successful sync" value={formatTime(lastSync)} />
            <Detail label="Storage used by this origin" value={formatBytes(storageEstimate?.usage)} />
            <Detail label="Storage quota estimate" value={formatBytes(storageEstimate?.quota)} />
            <Detail label="Storage persistence" value={persistentStorage === null ? 'Not reported by this browser' : persistentStorage ? 'Enabled' : 'Not enabled'} />
          </dl>
        )}
        <div className="mt-4 flex flex-wrap gap-2">
          <Link to="/sync" className="inline-flex min-h-[44px] items-center rounded-lg bg-primary px-4 py-2 text-sm font-bold text-white hover:opacity-90">Open Sync Center</Link>
          <Button variant="secondary" onClick={() => setAttempt((value) => value + 1)} disabled={loading}>Refresh device status</Button>
        </div>
      </Card>}

      {user?.role !== 'SUPER_ADMIN' && (
        <p className="text-xs leading-relaxed text-on-surface/60">
          Browser storage can be removed by device settings or browser cleanup. Synchronize attendance regularly to keep a server-confirmed copy.
        </p>
      )}
    </div>
  );
}
