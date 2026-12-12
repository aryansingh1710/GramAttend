import { useCallback, useEffect, useMemo, useState } from 'react';
import { Card } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { StatusBadge } from '../components/ui/StatusBadge';
import { getAttendanceForUserAndSchool, SYNC_STATUSES } from '../db/indexedDb';
import { getAttendanceRoster } from '../api/rosterApi';
import { syncAttendanceNow } from '../services/attendanceSync';
import { useAuth } from '../context/AuthContext';

const STATUS_BADGES = {
  [SYNC_STATUSES.PENDING]: ['pending', 'Pending Sync'],
  [SYNC_STATUSES.SYNCING]: ['neutral', 'Syncing'],
  [SYNC_STATUSES.SYNCED]: ['synced', 'Synced'],
  [SYNC_STATUSES.FAILED_RETRYABLE]: ['failed', 'Retry needed'],
  [SYNC_STATUSES.FAILED_PERMANENT]: ['failed', 'Failed permanently'],
};

function formatTime(value) {
  if (!value || !Number.isFinite(Date.parse(value))) return '—';
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short',
  }).format(new Date(value));
}

export function OfflineSyncCenterPage() {
  const { user } = useAuth();
  const [records, setRecords] = useState([]);
  const [students, setStudents] = useState([]);
  const [classes, setClasses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');
  const [attempt, setAttempt] = useState(0);
  const online = typeof navigator === 'undefined' || navigator.onLine;

  const loadQueue = useCallback(async () => {
    if (!user?.id || !user?.schoolId) {
      setError('Your signed-in school details are unavailable. Please sign in again.');
      setLoading(false);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const [attendance, rosterResult] = await Promise.all([
        getAttendanceForUserAndSchool(user.id, user.schoolId),
        getAttendanceRoster(user).then((roster) => ({ roster })).catch(() => ({ roster: null })),
      ]);
      setRecords(attendance);
      setStudents(rosterResult.roster?.students || []);
      setClasses(rosterResult.roster?.classes || []);
    } catch (loadError) {
      setError(loadError?.message || 'Unable to load local attendance records.');
    } finally {
      setLoading(false);
    }
  }, [user?.id, user?.schoolId, attempt]);

  useEffect(() => {
    loadQueue();
  }, [loadQueue]);

  const orderedRecords = useMemo(() => {
    const studentById = new Map(students.map((student) => [student.id, student]));
    const classById = new Map(classes.map((item) => [item.id, item]));
    return [...records]
      .map((record) => ({ ...record, student: studentById.get(record.studentId), classroom: classById.get(record.classId) }))
      .sort((a, b) => {
        const aPending = a.syncStatus === SYNC_STATUSES.SYNCED ? 1 : 0;
        const bPending = b.syncStatus === SYNC_STATUSES.SYNCED ? 1 : 0;
        return aPending - bPending || b.date.localeCompare(a.date) || (b.markedAt || '').localeCompare(a.markedAt || '');
      });
  }, [records, students, classes]);

  const counts = useMemo(() => ({
    pending: records.filter((record) => record.syncStatus === SYNC_STATUSES.PENDING).length,
    syncing: records.filter((record) => record.syncStatus === SYNC_STATUSES.SYNCING).length,
    synced: records.filter((record) => record.syncStatus === SYNC_STATUSES.SYNCED).length,
    failedRetryable: records.filter((record) => record.syncStatus === SYNC_STATUSES.FAILED_RETRYABLE).length,
    failedPermanent: records.filter((record) => record.syncStatus === SYNC_STATUSES.FAILED_PERMANENT).length,
  }), [records]);

  const lastSync = records
    .filter((record) => record.syncStatus === SYNC_STATUSES.SYNCED && record.syncedAt)
    .map((record) => record.syncedAt)
    .sort()
    .at(-1);
  const unsyncedCount = records.filter((record) => record.syncStatus !== SYNC_STATUSES.SYNCED).length;

  async function handleSync() {
    if (syncing) return;
    if (!online) {
      setFeedback('You are offline. Saved records will stay on this device until you are online.');
      return;
    }
    setSyncing(true);
    setError('');
    setFeedback('');
    try {
      const result = await syncAttendanceNow(user, { retryDuplicateConflicts: true });
      await loadQueue();
      setFeedback(
        result.total === 0
          ? 'Everything is already synchronized.'
          : `Sync finished: ${result.synced} synced, ${result.retryable} to retry, ${result.permanent} need attention.`
      );
    } catch (syncError) {
      setError(syncError?.response?.data?.message || syncError?.message || 'Unable to sync attendance.');
      await loadQueue();
    } finally {
      setSyncing(false);
    }
  }

  return (
    <div className="space-y-6">
      <Card
        title="Offline Sync Center"
        subtitle="Review locally saved records and send pending attendance when online."
        action={<Button variant="primary" onClick={handleSync} disabled={syncing || loading || !online}>
          {syncing ? 'Syncing...' : 'Sync Now'}
        </Button>}
      >
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          <div className="rounded-lg border border-on-surface/10 p-3"><p className="text-xs text-on-surface/70">Pending</p><p className="mt-1 text-xl font-bold tabular-nums">{counts.pending}</p></div>
          <div className="rounded-lg border border-on-surface/10 p-3"><p className="text-xs text-on-surface/70">Syncing</p><p className="mt-1 text-xl font-bold tabular-nums">{counts.syncing}</p></div>
          <div className="rounded-lg border border-on-surface/10 p-3"><p className="text-xs text-on-surface/70">Synced</p><p className="mt-1 text-xl font-bold tabular-nums">{counts.synced}</p></div>
          <div className="rounded-lg border border-on-surface/10 p-3"><p className="text-xs text-on-surface/70">Retry needed</p><p className="mt-1 text-xl font-bold tabular-nums">{counts.failedRetryable}</p></div>
          <div className="rounded-lg border border-on-surface/10 p-3"><p className="text-xs text-on-surface/70">Failed</p><p className="mt-1 text-xl font-bold tabular-nums">{counts.failedPermanent}</p></div>
        </div>
        <p className="mt-4 text-sm text-on-surface/70">Last successful sync: {formatTime(lastSync)}</p>
        {unsyncedCount > 0 && (
          <p role="alert" className="mt-4 rounded-lg border border-warning/35 bg-warning/10 px-3.5 py-3 text-sm text-on-surface">
            {unsyncedCount} attendance record{unsyncedCount === 1 ? '' : 's'} {unsyncedCount === 1 ? 'is' : 'are'} stored only on this device until the server confirms them. Do not clear browser data or uninstall this app while any records remain unsynced.
          </p>
        )}

        {error && <div role="alert" className="mt-4 rounded-lg border border-error/30 bg-error/10 px-3.5 py-2.5 text-sm text-error"><p>{error}</p><Button size="sm" variant="secondary" className="mt-2" onClick={() => setAttempt((value) => value + 1)}>Reload records</Button></div>}
        {feedback && <p role="status" className="mt-4 rounded-lg border border-primary/25 bg-primary/10 px-3.5 py-2.5 text-sm text-on-surface">{feedback}</p>}
        {loading ? <p role="status" className="py-8 text-center text-sm text-on-surface/70">Loading sync queue...</p> : !error && orderedRecords.length === 0 ? (
          <p className="py-8 text-center text-sm text-on-surface/70">No attendance records are saved on this device yet.</p>
        ) : !error && (
          <div className="mt-5 overflow-x-auto rounded-lg border border-on-surface/10">
            <table className="w-full min-w-[700px] border-collapse text-left text-sm">
              <thead className="bg-background text-xs uppercase tracking-wide text-on-surface/65"><tr>
                <th scope="col" className="px-4 py-3">Date</th><th scope="col" className="px-4 py-3">Student</th><th scope="col" className="px-4 py-3">Class</th><th scope="col" className="px-4 py-3">Attendance</th><th scope="col" className="px-4 py-3">Sync status</th><th scope="col" className="px-4 py-3">Details</th>
              </tr></thead>
              <tbody className="divide-y divide-on-surface/10">{orderedRecords.map((record) => {
                const [tone, label] = STATUS_BADGES[record.syncStatus] || ['neutral', 'Unknown'];
                return <tr key={record.clientRecordId}>
                  <td className="whitespace-nowrap px-4 py-3 font-mono">{record.date}</td>
                  <td className="px-4 py-3"><span className="block font-bold">{record.student?.name || 'Student'}</span><span className="font-mono text-xs text-on-surface/65">{record.student?.rollNumber || record.studentId}</span></td>
                  <td className="px-4 py-3">{record.classroom ? `${record.classroom.name} ${record.classroom.section}` : record.classId}</td>
                  <td className="px-4 py-3"><StatusBadge status={record.status === 'PRESENT' ? 'present' : 'absent'} label={record.status === 'PRESENT' ? 'Present' : 'Absent'} /></td>
                  <td className="px-4 py-3"><StatusBadge status={tone} label={label} /></td>
                  <td className="max-w-[260px] px-4 py-3 text-xs text-on-surface/70">{record.syncError || (record.syncStatus === SYNC_STATUSES.SYNCED ? `Confirmed ${formatTime(record.syncedAt)}` : '—')}</td>
                </tr>;
              })}</tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
