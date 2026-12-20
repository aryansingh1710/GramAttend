import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Card } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { StatusBadge } from '../components/ui/StatusBadge';
import { correctAttendanceRecord, getAttendanceHistory } from '../api/attendanceApi';
import { getAttendanceRoster } from '../api/rosterApi';
import { useAuth } from '../context/AuthContext';
import { hasRole, ROLES } from '../auth/roles';
import {
  applyServerAttendanceCorrection,
  getAttendanceForUserAndSchool,
  SYNC_STATUSES,
} from '../db/indexedDb';

const SYNC_LABELS = {
  [SYNC_STATUSES.PENDING]: ['pending', 'Pending Sync'],
  [SYNC_STATUSES.SYNCING]: ['neutral', 'Syncing'],
  [SYNC_STATUSES.SYNCED]: ['synced', 'Synced'],
  [SYNC_STATUSES.FAILED_RETRYABLE]: ['failed', 'Retry needed'],
  [SYNC_STATUSES.FAILED_PERMANENT]: ['failed', 'Failed'],
};

function formatMarkedAt(value) {
  if (typeof value !== 'string' || !Number.isFinite(Date.parse(value))) return '—';
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value));
}

export function AttendanceHistoryPage() {
  const { user } = useAuth();
  const [records, setRecords] = useState([]);
  const [serverRecords, setServerRecords] = useState([]);
  const [serverUnavailable, setServerUnavailable] = useState(false);
  const [serverTruncated, setServerTruncated] = useState(false);
  const [students, setStudents] = useState([]);
  const [classes, setClasses] = useState([]);
  const [classId, setClassId] = useState('');
  const [date, setDate] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [rosterUnavailable, setRosterUnavailable] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const loadSequence = useRef(0);
  const [activeCorrectionId, setActiveCorrectionId] = useState('');
  const [correctionStatus, setCorrectionStatus] = useState('');
  const [correctionReason, setCorrectionReason] = useState('');
  const [correctionSaving, setCorrectionSaving] = useState(false);
  const [correctionError, setCorrectionError] = useState('');
  const [correctionFeedback, setCorrectionFeedback] = useState('');

  const loadRoster = useCallback(async () => {
    try {
      const roster = await getAttendanceRoster(user);
      setStudents(roster.students || []);
      setClasses(roster.classes || []);
      setRosterUnavailable(false);
    } catch {
      setStudents([]);
      setClasses([]);
      setRosterUnavailable(true);
    }
  }, [user?.id, user?.schoolId, attempt]);

  useEffect(() => {
    loadRoster();
  }, [loadRoster]);

  const loadHistory = useCallback(async () => {
    const sequence = ++loadSequence.current;
    if (!user?.id || !user?.schoolId) {
      setError('Your signed-in school details are unavailable. Please sign in again.');
      setLoading(false);
      return;
    }

    setLoading(true);
    setError('');
    try {
      const params = {
        ...(classId ? { classId } : {}),
        ...(date ? { date } : {}),
      };
      const [attendance, historyResult] = await Promise.all([
        getAttendanceForUserAndSchool(user.id, user.schoolId),
        getAttendanceHistory(params).then((history) => ({ history })).catch(() => ({ history: null })),
      ]);
      if (sequence !== loadSequence.current) return;
      setRecords(attendance);
      setServerRecords(historyResult.history?.records || []);
      setServerUnavailable(!historyResult.history);
      setServerTruncated(historyResult.history?.truncated === true);
    } catch (loadError) {
      if (sequence !== loadSequence.current) return;
      setError(loadError?.message || 'Unable to load attendance history from this device.');
    } finally {
      if (sequence === loadSequence.current) setLoading(false);
    }
  }, [user?.id, user?.schoolId, classId, date, attempt]);

  useEffect(() => {
    loadHistory();
  }, [loadHistory]);

  const visibleRecords = useMemo(() => {
    const studentById = new Map(students.map((student) => [student.id, student]));
    const classById = new Map(classes.map((classroom) => [classroom.id, classroom]));
    const query = search.trim().toLocaleLowerCase();
    const mergedById = new Map(serverRecords.map((record) => [record.clientRecordId, {
      ...record,
      student: record.studentName ? { name: record.studentName, rollNumber: record.rollNumber } : undefined,
      classroom: record.className ? { name: record.className, section: record.section } : undefined,
      syncStatus: SYNC_STATUSES.SYNCED,
    }]));

    for (const record of records) {
      const serverRecord = mergedById.get(record.clientRecordId);
      const localRecord = {
        ...record,
        student: studentById.get(record.studentId),
        classroom: classById.get(record.classId),
      };
      mergedById.set(record.clientRecordId, {
        ...serverRecord,
        ...localRecord,
        student: localRecord.student || serverRecord?.student,
        classroom: localRecord.classroom || serverRecord?.classroom,
      });
    }

    return [...mergedById.values()]
      .filter((record) => (!classId || record.classId === classId) && (!date || record.date === date))
      .filter(({ student, classroom, studentId, classId: recordClassId }) => {
        if (!query) return true;
        return [
          student?.name,
          student?.rollNumber,
          studentId,
          classroom?.name,
          classroom?.section,
          recordClassId,
        ].some((value) => typeof value === 'string' && value.toLocaleLowerCase().includes(query));
      })
      .sort((a, b) => b.date.localeCompare(a.date) || (b.markedAt || '').localeCompare(a.markedAt || ''));
  }, [records, serverRecords, students, classes, classId, date, search]);

  const knownClasses = useMemo(() => {
    const byId = new Map(classes.map((classroom) => [classroom.id, classroom]));
    for (const record of [...records, ...serverRecords]) {
      if (!record.classId || byId.has(record.classId)) continue;
      byId.set(record.classId, {
        id: record.classId,
        name: record.className || 'Class',
        section: record.section || record.classId,
      });
    }
    return [...byId.values()];
  }, [classes, records, serverRecords]);

  function clearFilters() {
    setClassId('');
    setDate('');
    setSearch('');
  }

  function beginCorrection(record) {
    setActiveCorrectionId(record.id);
    setCorrectionStatus(record.status);
    setCorrectionReason('');
    setCorrectionError('');
    setCorrectionFeedback('');
  }

  function cancelCorrection() {
    setActiveCorrectionId('');
    setCorrectionStatus('');
    setCorrectionReason('');
    setCorrectionError('');
  }

  async function handleCorrectionSubmit(event, record) {
    event.preventDefault();
    const reason = correctionReason.trim();
    if (!reason) {
      setCorrectionError('Enter a reason for this correction.');
      return;
    }
    if (correctionStatus === record.status) {
      setCorrectionError('Choose the corrected attendance status.');
      return;
    }

    setCorrectionSaving(true);
    setCorrectionError('');
    setCorrectionFeedback('');
    try {
      const updated = await correctAttendanceRecord(record.id, {
        status: correctionStatus,
        reason,
      });
      const correction = {
        ...updated.correction,
        correctedByName: user?.name || null,
      };
      setServerRecords((current) => current.map((item) => item.clientRecordId === updated.clientRecordId
        ? { ...item, status: updated.status, corrections: [...(item.corrections || []), correction] }
        : item));

      let localCopyUpdated = true;
      const localRecord = records.find((item) => item.clientRecordId === updated.clientRecordId);
      if (localRecord?.syncStatus === SYNC_STATUSES.SYNCED) {
        try {
          await applyServerAttendanceCorrection({
            clientRecordId: updated.clientRecordId,
            userId: user.id,
            schoolId: user.schoolId,
            status: updated.status,
          });
        } catch {
          localCopyUpdated = false;
        }
      }
      setRecords((current) => current.map((item) => item.clientRecordId === updated.clientRecordId
        ? { ...item, status: updated.status }
        : item));
      setCorrectionFeedback(localCopyUpdated
        ? 'Attendance corrected. The reason has been added to its audit history.'
        : 'Attendance corrected on the server. This device could not refresh its local copy.');
      cancelCorrection();
    } catch (correctionRequestError) {
      setCorrectionError(correctionRequestError?.response?.data?.message || correctionRequestError?.message || 'Unable to correct attendance.');
    } finally {
      setCorrectionSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <Card title="Attendance History" subtitle="Server-confirmed records and attendance saved on this device.">
        <div className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_1.5fr_auto] lg:items-end">
          <div>
            <label htmlFor="history-class" className="mb-1 block text-sm font-bold">Class</label>
            <select id="history-class" value={classId} onChange={(event) => setClassId(event.target.value)} className="min-h-[44px] w-full rounded-lg border border-on-surface/20 bg-white px-3 text-sm">
              <option value="">All classes</option>
              {knownClasses.map((item) => (
                <option key={item.id} value={item.id}>{item.name} {item.section}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="history-date" className="mb-1 block text-sm font-bold">Date</label>
            <input id="history-date" type="date" value={date} onChange={(event) => setDate(event.target.value)} className="min-h-[44px] w-full rounded-lg border border-on-surface/20 bg-white px-3 text-sm" />
          </div>
          <div>
            <label htmlFor="history-search" className="mb-1 block text-sm font-bold">Find a student</label>
            <input id="history-search" type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Name or roll number" className="min-h-[44px] w-full rounded-lg border border-on-surface/20 bg-white px-3 text-sm" />
          </div>
          <Button variant="secondary" onClick={clearFilters} disabled={!classId && !date && !search}>Clear filters</Button>
        </div>

        {rosterUnavailable && !loading && (
          <p role="status" className="mb-4 rounded-lg bg-warning/10 px-3 py-2 text-sm text-on-surface/80">
            Class and student names are unavailable offline. Records are shown by their saved IDs.
          </p>
        )}
        {serverUnavailable && !loading && (
          <p role="status" className="mb-4 rounded-lg bg-warning/10 px-3 py-2 text-sm text-on-surface/80">
            Server history is unavailable. Showing records saved on this device only.
          </p>
        )}
        {serverTruncated && !loading && !serverUnavailable && (
          <p role="status" className="mb-4 rounded-lg bg-warning/10 px-3 py-2 text-sm text-on-surface/80">
            Showing the latest 500 server records. Filter by class or date to narrow the list.
          </p>
        )}
        {error && (
          <div role="alert" className="mb-4 rounded-lg border border-error/30 bg-error/10 px-3.5 py-2.5 text-sm text-error">
            <p>{error}</p>
            <Button size="sm" variant="secondary" className="mt-2" onClick={() => setAttempt((value) => value + 1)}>Try again</Button>
          </div>
        )}
        {correctionFeedback && <p role="status" className="mb-4 rounded-lg border border-primary/25 bg-primary/10 px-3.5 py-2.5 text-sm">{correctionFeedback}</p>}
        {loading ? (
          <p role="status" className="py-6 text-center text-sm text-on-surface/70">Loading attendance history...</p>
        ) : !error && visibleRecords.length === 0 ? (
          <p className="py-8 text-center text-sm text-on-surface/70">
            {records.length || serverRecords.length
              ? 'No records match these filters.'
              : serverUnavailable
                ? 'No attendance has been saved on this device yet.'
                : 'No attendance records found for these filters.'}
          </p>
        ) : !error && (
          <>
            <p className="mb-3 text-sm text-on-surface/70" aria-live="polite">{visibleRecords.length} record{visibleRecords.length === 1 ? '' : 's'}</p>
            <div className="overflow-x-auto rounded-lg border border-on-surface/10">
              <table className="w-full min-w-[980px] border-collapse text-left text-sm">
                <thead className="bg-background text-xs uppercase tracking-wide text-on-surface/65">
                  <tr>
                    <th scope="col" className="px-4 py-3">Date</th>
                    <th scope="col" className="px-4 py-3">Student</th>
                    <th scope="col" className="px-4 py-3">Class</th>
                    <th scope="col" className="px-4 py-3">Attendance</th>
                    <th scope="col" className="px-4 py-3">Sync status</th>
                    <th scope="col" className="px-4 py-3">Saved (IST)</th>
                    <th scope="col" className="px-4 py-3">Correction history</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-on-surface/10">
                  {visibleRecords.map((record) => {
                    const [syncTone, syncLabel] = SYNC_LABELS[record.syncStatus] || ['neutral', 'Unknown'];
                    return (
                      <tr key={record.clientRecordId}>
                        <td className="whitespace-nowrap px-4 py-3 font-mono">{record.date}</td>
                        <td className="px-4 py-3">
                          <span className="block font-bold">{record.student?.name || 'Student'}</span>
                          <span className="font-mono text-xs text-on-surface/65">Roll: {record.student?.rollNumber || record.studentId || '—'}</span>
                        </td>
                        <td className="px-4 py-3">{record.classroom ? `${record.classroom.name} ${record.classroom.section}` : record.classId || 'Class'}</td>
                        <td className="px-4 py-3"><StatusBadge status={record.status === 'PRESENT' ? 'present' : 'absent'} label={record.status === 'PRESENT' ? 'Present' : 'Absent'} /></td>
                        <td className="px-4 py-3"><StatusBadge status={syncTone} label={syncLabel} /></td>
                        <td className="whitespace-nowrap px-4 py-3 text-xs text-on-surface/70">{formatMarkedAt(record.markedAt)}</td>
                        <td className="min-w-[280px] px-4 py-3 align-top">
                          {record.corrections?.length > 0 && (
                            <details className="mb-2">
                              <summary className="cursor-pointer font-semibold">{record.corrections.length} correction{record.corrections.length === 1 ? '' : 's'}</summary>
                              <ol className="mt-2 space-y-2 text-xs text-on-surface/75">
                                {record.corrections.map((correction, index) => (
                                  <li key={`${record.clientRecordId}:${index}`}>
                                    <strong>{correction.previousStatus} to {correction.newStatus}</strong>
                                    {' '}by {correction.correctedByName || 'School Admin'} on {formatMarkedAt(correction.correctedAt)}.
                                    <span className="block">Reason: {correction.reason}</span>
                                  </li>
                                ))}
                              </ol>
                            </details>
                          )}
                          {hasRole(user?.role, ROLES.SCHOOL_ADMIN) && record.syncStatus === SYNC_STATUSES.SYNCED && record.id && (
                            activeCorrectionId === record.id ? (
                              <form className="space-y-2" onSubmit={(event) => handleCorrectionSubmit(event, record)}>
                                <div>
                                  <label htmlFor={`correction-status-${record.clientRecordId}`} className="block text-xs font-bold">Correct status</label>
                                  <select
                                    id={`correction-status-${record.clientRecordId}`}
                                    value={correctionStatus}
                                    onChange={(event) => setCorrectionStatus(event.target.value)}
                                    disabled={correctionSaving}
                                    className="mt-1 min-h-[40px] w-full rounded-lg border border-on-surface/20 bg-white px-2 text-sm"
                                  >
                                    <option value="PRESENT">Present</option>
                                    <option value="ABSENT">Absent</option>
                                  </select>
                                </div>
                                <div>
                                  <label htmlFor={`correction-reason-${record.clientRecordId}`} className="block text-xs font-bold">Reason (required)</label>
                                  <textarea
                                    id={`correction-reason-${record.clientRecordId}`}
                                    value={correctionReason}
                                    onChange={(event) => setCorrectionReason(event.target.value)}
                                    maxLength={300}
                                    required
                                    rows={2}
                                    disabled={correctionSaving}
                                    className="mt-1 w-full rounded-lg border border-on-surface/20 bg-white px-2 py-1.5 text-sm"
                                  />
                                </div>
                                {correctionError && <p role="alert" className="text-xs text-error">{correctionError}</p>}
                                <div className="flex flex-wrap gap-2">
                                  <Button type="submit" size="sm" disabled={correctionSaving || !correctionReason.trim() || correctionStatus === record.status}>
                                    {correctionSaving ? 'Saving...' : 'Save correction'}
                                  </Button>
                                  <Button type="button" size="sm" variant="secondary" disabled={correctionSaving} onClick={cancelCorrection}>Cancel</Button>
                                </div>
                              </form>
                            ) : (
                              <Button size="sm" variant="secondary" onClick={() => beginCorrection(record)}>Correct</Button>
                            )
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </Card>
    </div>
  );
}
