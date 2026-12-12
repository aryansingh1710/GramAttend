import { useCallback, useEffect, useState } from 'react';
import { Card } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { StatusBadge } from '../components/ui/StatusBadge';
import { getAttendanceReport } from '../api/attendanceApi';
import { getAttendanceRoster } from '../api/rosterApi';
import { useAuth } from '../context/AuthContext';
import { getAttendanceForUserAndSchool, SYNC_STATUSES } from '../db/indexedDb';
import { getKolkataDateString } from '../services/attendanceStorage';

function Metric({ label, value, detail }) {
  return (
    <div className="rounded-lg border border-on-surface/10 bg-background p-4">
      <p className="font-sans text-sm text-on-surface/70">{label}</p>
      <p className="mt-1 font-heading text-2xl font-bold tabular-nums">{value}</p>
      {detail && <p className="mt-1 font-sans text-xs text-on-surface/65">{detail}</p>}
    </div>
  );
}

function attendancePercent(present, total) {
  return total ? `${Math.round((present / total) * 100)}%` : '—';
}

export function ReportsPage() {
  const { user } = useAuth();
  const [report, setReport] = useState(null);
  const [localRecords, setLocalRecords] = useState([]);
  const [classes, setClasses] = useState([]);
  const [mode, setMode] = useState('daily');
  const [classId, setClassId] = useState('');
  const [date, setDate] = useState(getKolkataDateString());
  const [month, setMonth] = useState(() => getKolkataDateString().slice(0, 7));
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);

  const period = mode === 'daily' ? date : month;
  const loadReport = useCallback(async () => {
    if (!user?.id || !user?.schoolId) {
      setError('Your signed-in school details are unavailable. Please sign in again.');
      setLoading(false);
      return;
    }
    if (!period) {
      setError('Choose a valid date or month to prepare the report.');
      setLoading(false);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const params = { [mode === 'daily' ? 'date' : 'month']: period };
      if (classId) params.classId = classId;
      const [serverReport, local, rosterResult] = await Promise.all([
        getAttendanceReport(params),
        getAttendanceForUserAndSchool(user.id, user.schoolId).catch(() => []),
        getAttendanceRoster(user).then((roster) => ({ roster })).catch(() => ({ roster: null })),
      ]);
      setReport(serverReport);
      setLocalRecords(local);
      setClasses(rosterResult.roster?.classes || []);
    } catch (loadError) {
      setError(loadError?.response?.data?.message || loadError?.message || 'Unable to load the server attendance report.');
    } finally {
      setLoading(false);
    }
  }, [user?.id, user?.schoolId, mode, period, classId, attempt]);

  useEffect(() => {
    loadReport();
  }, [loadReport]);

  const pendingCount = localRecords.filter((record) => {
    const inScope = (!classId || record.classId === classId) &&
      (mode === 'daily' ? record.date === date : record.date?.startsWith(`${month}-`));
    return inScope && record.syncStatus !== SYNC_STATUSES.SYNCED;
  }).length;
  const selectedClass = classes.find((item) => item.id === classId);
  const classLabel = selectedClass ? `${selectedClass.name} ${selectedClass.section}` : 'All authorized classes';

  return (
    <div className="space-y-6">
      <Card title="Attendance Reports" subtitle="Server-confirmed daily and monthly attendance summaries.">
        <div className="mb-5 flex flex-wrap gap-2" role="group" aria-label="Report period">
          <Button variant={mode === 'daily' ? 'primary' : 'secondary'} aria-pressed={mode === 'daily'} onClick={() => setMode('daily')}>Daily</Button>
          <Button variant={mode === 'monthly' ? 'primary' : 'secondary'} aria-pressed={mode === 'monthly'} onClick={() => setMode('monthly')}>Monthly</Button>
        </div>

        <div className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="report-class" className="mb-1 block text-sm font-bold">Class</label>
            <select id="report-class" value={classId} onChange={(event) => setClassId(event.target.value)} className="min-h-[44px] w-full rounded-lg border border-on-surface/20 bg-white px-3 text-sm">
              <option value="">All authorized classes</option>
              {classes.map((item) => <option key={item.id} value={item.id}>{item.name} {item.section}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="report-period" className="mb-1 block text-sm font-bold">{mode === 'daily' ? 'Date (IST)' : 'Month'}</label>
            {mode === 'daily' ? (
              <input id="report-period" type="date" value={date} onChange={(event) => setDate(event.target.value)} className="min-h-[44px] w-full rounded-lg border border-on-surface/20 bg-white px-3 text-sm" />
            ) : (
              <input id="report-period" type="month" value={month} onChange={(event) => setMonth(event.target.value)} className="min-h-[44px] w-full rounded-lg border border-on-surface/20 bg-white px-3 text-sm" />
            )}
          </div>
        </div>

        {error && (
          <div role="alert" className="mb-4 rounded-lg border border-error/30 bg-error/10 px-3.5 py-2.5 text-sm text-error">
            <p>{error}</p>
            <Button size="sm" variant="secondary" className="mt-2" onClick={() => setAttempt((value) => value + 1)}>Try again</Button>
          </div>
        )}
        {loading ? (
          <p role="status" className="py-6 text-center text-sm text-on-surface/70">Preparing report...</p>
        ) : !error && report && (
          <>
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-y border-on-surface/10 py-3">
              <p className="font-sans text-sm font-bold">{mode === 'daily' ? 'Daily' : 'Monthly'} report · {period} · {classLabel}</p>
              <StatusBadge status="synced" label="Server-confirmed" />
            </div>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Metric label="Attendance records" value={report.total} detail="Confirmed by the server" />
              <Metric label="Present" value={report.present} />
              <Metric label="Absent" value={report.absent} />
              <Metric label="Attendance rate" value={attendancePercent(report.present, report.total)} />
            </div>
            <div className="mt-4 rounded-lg border border-warning/25 bg-warning/10 px-4 py-3">
              <p className="text-sm font-bold">Pending or failed on this device: {pendingCount}</p>
              <p className="mt-1 text-xs text-on-surface/70">These records are excluded until the server confirms them.</p>
            </div>

            {mode === 'monthly' && (
              <div className="mt-6">
                <h3 className="mb-3 font-heading text-base font-semibold">Student summary</h3>
                {report.students.length === 0 ? (
                  <p className="py-6 text-center text-sm text-on-surface/70">No server-confirmed attendance records for this period.</p>
                ) : (
                  <div className="overflow-x-auto rounded-lg border border-on-surface/10">
                    <table className="w-full min-w-[720px] border-collapse text-left text-sm">
                      <thead className="bg-background text-xs uppercase tracking-wide text-on-surface/65"><tr>
                        <th scope="col" className="px-4 py-3">Student</th><th scope="col" className="px-4 py-3">Class</th><th scope="col" className="px-4 py-3">Days recorded</th><th scope="col" className="px-4 py-3">Present</th><th scope="col" className="px-4 py-3">Absent</th><th scope="col" className="px-4 py-3">Attendance rate</th>
                      </tr></thead>
                      <tbody className="divide-y divide-on-surface/10">{report.students.map((student) => {
                        const days = student.present + student.absent;
                        return <tr key={`${student.classId}:${student.studentId}`}>
                          <td className="px-4 py-3"><span className="block font-bold">{student.studentName || 'Student'}</span><span className="font-mono text-xs text-on-surface/65">Roll: {student.rollNumber || student.studentId}</span></td>
                          <td className="px-4 py-3">{student.className ? `${student.className} ${student.section || ''}` : student.classId}</td>
                          <td className="px-4 py-3 tabular-nums">{student.daysRecorded}</td>
                          <td className="px-4 py-3 tabular-nums">{student.present}</td>
                          <td className="px-4 py-3 tabular-nums">{student.absent}</td>
                          <td className="px-4 py-3 tabular-nums">{attendancePercent(student.present, days)}</td>
                        </tr>;
                      })}</tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </Card>
    </div>
  );
}
