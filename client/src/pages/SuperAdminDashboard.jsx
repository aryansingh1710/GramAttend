import { useEffect, useMemo, useState } from 'react';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { StatusBadge } from '../components/ui/StatusBadge';
import { getPlatformOverview } from '../api/superAdminApi';

function formatNumber(value) {
  return Number.isFinite(value) ? new Intl.NumberFormat('en-IN').format(value) : '—';
}

function dayLabel(date, index, length) {
  if (index === length - 1) return 'Today';
  const value = new Date(`${date}T00:00:00.000Z`);
  return Number.isFinite(value.getTime())
    ? new Intl.DateTimeFormat('en-IN', { weekday: 'short', timeZone: 'UTC' }).format(value)
    : '—';
}

function MetricCard({ label, value, detail, icon, tone }) {
  return (
    <article className="flex min-h-36 flex-col gap-3 rounded-xl border border-outline-variant bg-surface p-5 shadow-sm">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-sm font-medium text-on-surface-variant">{label}</h2>
        <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg ${tone}`}>
          <span className="material-symbols-outlined text-xl" aria-hidden="true">{icon}</span>
        </span>
      </div>
      <p className="font-heading text-3xl font-semibold tabular-nums text-on-surface">{formatNumber(value)}</p>
      <p className="text-xs text-on-surface-variant">{detail}</p>
    </article>
  );
}

function EmptyPanel({ icon, title, detail }) {
  return (
    <div className="flex min-h-44 flex-col items-center justify-center rounded-lg border border-dashed border-outline bg-surface-container-low px-5 py-8 text-center">
      <span className="material-symbols-outlined mb-3 text-3xl text-on-surface-variant" aria-hidden="true">{icon}</span>
      <p className="text-sm font-semibold text-on-surface">{title}</p>
      <p className="mt-1 max-w-sm text-sm text-on-surface-variant">{detail}</p>
    </div>
  );
}

function AttendanceChart({ days }) {
  const daysWithRecords = days.filter((day) => day.total > 0);
  const total = daysWithRecords.reduce((sum, day) => sum + day.total, 0);
  const present = daysWithRecords.reduce((sum, day) => sum + day.present, 0);
  const averageRate = total > 0 ? Math.round((present / total) * 1000) / 10 : null;

  return (
    <Card
      title="Platform-wide attendance overview"
      subtitle="Recorded attendance across schools for the last seven calendar days."
      action={averageRate === null ? null : (
        <span className="rounded-full bg-primary-container px-3 py-1 text-xs font-semibold text-on-primary-container">
          Avg {averageRate.toFixed(1)}%
        </span>
      )}
      className="xl:col-span-8"
    >
      {daysWithRecords.length === 0 ? (
        <EmptyPanel
          icon="bar_chart"
          title="No attendance recorded this week"
          detail="The chart will fill in as schools synchronize their attendance records."
        />
      ) : (
        <div className="grid h-56 grid-cols-7 items-end gap-2 border-b border-outline-variant px-1 pt-3 sm:gap-4">
          {days.map((day, index) => (
            <div key={day.date} className="flex h-full min-w-0 flex-col items-center justify-end gap-2">
              <span className="text-[11px] tabular-nums text-on-surface-variant">
                {day.total ? `${day.rate}%` : '—'}
              </span>
              <div className="flex h-full w-full max-w-10 items-end">
                <div
                  className={`w-full rounded-t-sm ${day.total ? (index === days.length - 1 ? 'bg-success' : 'bg-primary') : 'bg-surface-container-high'}`}
                  style={{ height: day.total ? `${Math.max(day.rate, 3)}%` : '3px' }}
                  title={day.total ? `${day.present} present out of ${day.total}` : 'No records'}
                />
              </div>
              <span className="text-[11px] text-on-surface-variant">{dayLabel(day.date, index, days.length)}</span>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

export function SuperAdminDashboard({ user }) {
  const [online, setOnline] = useState(() => typeof navigator === 'undefined' || navigator.onLine);
  const [overview, setOverview] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const updateConnection = () => setOnline(typeof navigator === 'undefined' || navigator.onLine);
    window.addEventListener('online', updateConnection);
    window.addEventListener('offline', updateConnection);
    return () => {
      window.removeEventListener('online', updateConnection);
      window.removeEventListener('offline', updateConnection);
    };
  }, []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    getPlatformOverview()
      .then((data) => {
        if (active) setOverview(data);
      })
      .catch((loadError) => {
        if (active) {
          setError(loadError?.response?.data?.message || loadError?.message || 'Unable to load platform overview.');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [attempt]);

  const metrics = useMemo(() => [
    {
      label: 'Registered schools',
      value: overview?.schools?.total,
      detail: `${formatNumber(overview?.schools?.active)} active`,
      icon: 'domain',
      tone: 'bg-primary-container text-primary',
    },
    {
      label: 'Active schools',
      value: overview?.schools?.active,
      detail: `${formatNumber(overview?.schools?.inactive)} inactive`,
      icon: 'verified',
      tone: 'bg-warning-container text-on-warning-container',
    },
    {
      label: 'Active teachers',
      value: overview?.teachers?.active,
      detail: `${formatNumber(overview?.teachers?.total)} teacher accounts`,
      icon: 'badge',
      tone: 'bg-secondary-container text-on-secondary-container',
    },
    {
      label: 'Enrolled students',
      value: overview?.students?.active,
      detail: `${formatNumber(overview?.students?.total)} student records`,
      icon: 'groups',
      tone: 'bg-success-container text-on-success-container',
    },
  ], [overview]);

  const days = overview?.attendance?.last7Days || [];
  const schools = overview?.recentSchools || [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <StatusBadge status={online ? 'online' : 'offline'} label={online ? 'Network online' : 'Device offline'} />
            {user?.name && <span className="text-xs text-on-surface-variant">Signed in as {user.name}</span>}
          </div>
          <h1 className="font-heading text-2xl font-semibold tracking-tight text-on-surface">
            Platform governance &amp; school oversight
          </h1>
          <p className="mt-1 max-w-3xl text-sm text-on-surface-variant">
            Monitor registered schools, platform-wide attendance and synchronization health.
          </p>
        </div>
        <span className="inline-flex items-center gap-2 rounded-lg border border-outline-variant bg-surface px-3 py-2 text-sm font-medium text-on-surface-variant">
          <span className="material-symbols-outlined text-lg" aria-hidden="true">admin_panel_settings</span>
          Super Admin
        </span>
      </div>

      {error && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-error/30 bg-error-container px-4 py-3 text-sm text-on-error-container">
          <p>{error}</p>
          <Button size="sm" variant="secondary" onClick={() => setAttempt((value) => value + 1)} disabled={loading}>
            Retry
          </Button>
        </div>
      )}

      <section aria-label="Platform metrics" className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {metrics.map((metric) => <MetricCard key={metric.label} {...metric} />)}
      </section>

      <section className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <AttendanceChart days={days} />
        <Card
          title="Platform activity"
          subtitle="Recent school registrations and synchronization events."
          className="xl:col-span-4"
        >
          <EmptyPanel
            icon="event_note"
            title="Activity history isn’t available"
            detail="This workspace doesn’t have a platform activity log yet."
          />
        </Card>
      </section>

      <Card
        title="School oversight"
        subtitle="Recently registered schools and their active student counts."
        className="overflow-hidden"
      >
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] border-collapse text-left">
            <thead className="bg-surface-container-low">
              <tr className="border-y border-outline-variant">
                <th scope="col" className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-on-surface-variant">School</th>
                <th scope="col" className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-on-surface-variant">School code</th>
                <th scope="col" className="px-4 py-3 text-right text-xs font-semibold uppercase tracking-wide text-on-surface-variant">Active students</th>
                <th scope="col" className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-on-surface-variant">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-outline-variant">
              {schools.map((school) => (
                <tr key={school.id} className="hover:bg-surface-container-low">
                  <td className="px-4 py-3 text-sm font-medium text-on-surface">{school.name}</td>
                  <td className="px-4 py-3 font-mono text-xs text-on-surface-variant">{school.schoolCode}</td>
                  <td className="px-4 py-3 text-right text-sm tabular-nums text-on-surface">{formatNumber(school.studentCount)}</td>
                  <td className="px-4 py-3">
                    <StatusBadge status={school.isActive ? 'synced' : 'neutral'} label={school.isActive ? 'Active' : 'Inactive'} />
                  </td>
                </tr>
              ))}
              {!loading && !error && schools.length === 0 && (
                <tr>
                  <td colSpan={4} className="px-4 py-10">
                    <EmptyPanel icon="domain_disabled" title="No schools registered" detail="Registered schools will appear here." />
                  </td>
                </tr>
              )}
              {loading && schools.length === 0 && (
                <tr><td colSpan={4} className="px-4 py-10 text-center text-sm text-on-surface-variant">Loading school records…</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
