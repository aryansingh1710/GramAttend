import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Card } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { StatusBadge } from '../components/ui/StatusBadge';
import { useAuth } from '../context/AuthContext';
import { SuperAdminDashboard } from './SuperAdminDashboard';
import { getAttendanceRoster } from '../api/rosterApi';
import {
  getAttendanceSummary,
  getKolkataDateString,
  getLocalAttendanceForClassDate,
} from '../services/attendanceStorage';
import { ParentDashboard } from './ParentDashboard';
import { ROLES } from '../auth/roles';

const EMPTY_SUMMARY = {
  total: 0,
  pendingCount: 0,
  syncingCount: 0,
  syncedCount: 0,
  failedRetryableCount: 0,
  failedPermanentCount: 0,
  lastSavedAt: null,
};

function Metric({ label, value, detail }) {
  return (
    <div className="rounded-lg border border-on-surface/10 bg-background p-4">
      <p className="font-sans text-sm text-on-surface/70">{label}</p>
      <p className="mt-1 font-heading text-2xl font-bold tabular-nums">{value}</p>
      {detail && <p className="mt-1 font-sans text-xs text-on-surface/65">{detail}</p>}
    </div>
  );
}

export function DashboardPage() {
  const { user } = useAuth();
  if (user?.role === ROLES.SUPER_ADMIN) {
    return <SuperAdminDashboard user={user} />;
  }
  if (user?.role === ROLES.PARENT) return <ParentDashboard />;
  return <SchoolDashboard user={user} />;
}

function SchoolDashboard({ user }) {
  const [summary, setSummary] = useState(EMPTY_SUMMARY);
  const [today, setToday] = useState({ total: 0, present: 0, absent: 0 });
  const [classCount, setClassCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const todayDate = getKolkataDateString();

  const loadDashboard = useCallback(async () => {
    if (!user?.id || !user?.schoolId) {
      setError('Your signed-in school details are unavailable. Please sign in again.');
      setLoading(false);
      return;
    }

    setLoading(true);
    setError('');
    try {
      const [allSummary, todaySummary, roster] = await Promise.all([
        getAttendanceSummary(user),
        getAttendanceSummary(user, { date: todayDate }),
        getAttendanceRoster(user),
      ]);
      const dailyRecords = (await Promise.all(
        roster.classes.map((classroom) =>
          getLocalAttendanceForClassDate(user, classroom.id, todayDate)
        )
      )).flat();

      setSummary(allSummary);
      setToday({
        total: todaySummary.total,
        present: dailyRecords.filter((record) => record.status === 'PRESENT').length,
        absent: dailyRecords.filter((record) => record.status === 'ABSENT').length,
      });
      setClassCount(roster.classes.length);
    } catch (loadError) {
      setError(loadError?.message || 'Unable to load your attendance overview.');
    } finally {
      setLoading(false);
    }
  }, [user?.id, user?.schoolId, todayDate, attempt]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  const latestSaved = summary.lastSavedAt
    ? new Intl.DateTimeFormat('en-IN', {
        timeZone: 'Asia/Kolkata',
        dateStyle: 'medium',
        timeStyle: 'short',
      }).format(new Date(summary.lastSavedAt))
    : 'No attendance saved yet';

  return (
    <div className="space-y-6">
      <Card
        title="Your school at a glance"
        subtitle={`Attendance overview for ${todayDate} (IST)`}
        action={<StatusBadge status={summary.pendingCount ? 'pending' : 'synced'}
          label={summary.pendingCount ? `${summary.pendingCount} Pending Sync` : 'Up to date'} />}
      >
        {error && (
          <div role="alert" className="mb-4 rounded-lg border border-error/30 bg-error/10 px-3.5 py-2.5 text-sm text-error">
            <p>{error}</p>
            <Button size="sm" variant="secondary" className="mt-2" onClick={() => setAttempt((value) => value + 1)}>
              Try again
            </Button>
          </div>
        )}

        {loading ? (
          <p role="status" className="text-sm text-on-surface/70">Loading your attendance overview...</p>
        ) : !error && (
          <>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Metric label="Classes" value={classCount} />
              <Metric label="Marked today" value={today.total} detail={`${today.present} present · ${today.absent} absent`} />
              <Metric label="Pending sync" value={summary.pendingCount + summary.syncingCount} detail={`${summary.syncingCount} currently syncing`} />
              <Metric label="Failed sync" value={summary.failedRetryableCount + summary.failedPermanentCount} detail={`${summary.failedPermanentCount} need attention`} />
            </div>
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-on-surface/10 pt-4">
              <p className="text-sm text-on-surface/70">Latest local save: {latestSaved}</p>
              {user?.role === ROLES.TEACHER ? <div className="flex flex-wrap gap-2">
                <Link to="/attendance" className="inline-flex min-h-[44px] items-center rounded-lg bg-primary px-4 py-2 text-sm font-bold text-white hover:opacity-90">Mark attendance</Link>
                <Link to="/sync" className="inline-flex min-h-[44px] items-center rounded-lg border border-on-surface/20 bg-white px-4 py-2 text-sm font-bold hover:bg-background">Open sync center</Link>
              </div> : <div className="flex flex-wrap gap-2">
                <Link to="/history" className="inline-flex min-h-[44px] items-center rounded-lg border border-on-surface/20 bg-white px-4 py-2 text-sm font-bold hover:bg-background">Attendance history</Link>
                <Link to="/reports" className="inline-flex min-h-[44px] items-center rounded-lg border border-on-surface/20 bg-white px-4 py-2 text-sm font-bold hover:bg-background">View reports</Link>
              </div>}
            </div>
          </>
        )}
      </Card>

      <Card title="Attendance saved on this device" subtitle="Local records are counted here, including records waiting to sync.">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <Metric label="All records" value={summary.total} />
          <Metric label="Server confirmed" value={summary.syncedCount} />
          <Metric label="Waiting to sync" value={summary.pendingCount} />
        </div>
        <p className="mt-3 text-xs text-on-surface/60">Reports will identify local records separately from server-confirmed attendance.</p>
      </Card>
    </div>
  );
}
