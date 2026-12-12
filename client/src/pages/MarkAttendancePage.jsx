import { useEffect, useRef, useState } from 'react';
import { Card } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { StatusBadge } from '../components/ui/StatusBadge';
import { useAuth } from '../context/AuthContext';
import {
  getKolkataDateString,
  getLocalAttendanceForClassDate,
  saveAttendanceBatch,
} from '../services/attendanceStorage';
import {
  getAttendanceRoster,
  normalizeAttendanceRoster,
} from '../api/rosterApi';

export function MarkAttendancePage({ classes: suppliedClasses, students: suppliedStudents } = {}) {
  const { user } = useAuth();
  const [classes, setClasses] = useState([]);
  const [students, setStudents] = useState([]);
  const [rosterLoading, setRosterLoading] = useState(
    suppliedClasses === undefined || suppliedStudents === undefined
  );
  const [rosterError, setRosterError] = useState('');
  const [rosterIsCached, setRosterIsCached] = useState(false);
  const [selectedClassId, setSelectedClassId] = useState('');
  const [attendanceDate, setAttendanceDate] = useState(() => getKolkataDateString());
  const [statuses, setStatuses] = useState({});
  const [statusesSelectionKey, setStatusesSelectionKey] = useState(null);
  const [attendanceLoading, setAttendanceLoading] = useState(false);
  const [attendanceLoadError, setAttendanceLoadError] = useState('');
  const [attendanceLoadAttempt, setAttendanceLoadAttempt] = useState(0);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState({ type: '', message: '' });
  const savingRef = useRef(false);

  const selectionKey = JSON.stringify([
    user?.id,
    user?.schoolId,
    selectedClassId,
    attendanceDate,
  ]);
  const attendanceSelectionReady =
    Boolean(selectedClassId && attendanceDate) &&
    !attendanceLoading &&
    !attendanceLoadError &&
    statusesSelectionKey === selectionKey;
  const classStudents = students.filter((s) => s.classId === selectedClassId);

  useEffect(() => {
    if (suppliedClasses !== undefined && suppliedStudents !== undefined) {
      setClasses(suppliedClasses);
      setStudents(suppliedStudents);
      setRosterLoading(false);
      setRosterError('');
      setRosterIsCached(false);
      return;
    }

    let active = true;
    async function loadRoster() {
      setRosterLoading(true);
      setRosterError('');
      try {
        const rosterData =
          suppliedClasses !== undefined && suppliedStudents !== undefined
            ? { classes: suppliedClasses, students: suppliedStudents }
            : await getAttendanceRoster(user);
        const roster = normalizeAttendanceRoster(rosterData);
        if (!active) return;
        setClasses(roster.classes);
        setStudents(roster.students);
        setRosterIsCached(roster.isCached === true);
      } catch (error) {
        if (!active) return;
        setClasses([]);
        setStudents([]);
        setRosterIsCached(false);
        setRosterError(error?.message || 'Failed to load the class roster.');
      } finally {
        if (active) setRosterLoading(false);
      }
    }
    loadRoster();
    return () => {
      active = false;
    };
  }, [suppliedClasses, suppliedStudents, user?.id, user?.schoolId]);

  useEffect(() => {
    let active = true;
    async function loadSaved() {
      setStatuses({});
      setStatusesSelectionKey(null);
      setAttendanceLoadError('');

      if (!user?.id || !user?.schoolId || !selectedClassId || !attendanceDate) {
        setAttendanceLoading(false);
        return;
      }

      setAttendanceLoading(true);
      try {
        const saved = await getLocalAttendanceForClassDate(
          user,
          selectedClassId,
          attendanceDate
        );
        if (!active) return;
        const map = {};
        for (const rec of saved) {
          map[rec.studentId] = rec.status;
        }
        setStatuses(map);
        setStatusesSelectionKey(selectionKey);
      } catch (error) {
        if (!active) return;
        setStatuses({});
        setAttendanceLoadError(
          error?.message || 'Unable to load saved attendance from this device.'
        );
      } finally {
        if (active) setAttendanceLoading(false);
      }
    }
    loadSaved();
    return () => {
      active = false;
    };
  }, [
    user?.id,
    user?.schoolId,
    selectedClassId,
    attendanceDate,
    attendanceLoadAttempt,
    selectionKey,
  ]);

  useEffect(() => {
    if (!selectedClassId && classes.length > 0) {
      setSelectedClassId(classes[0].id);
    }
  }, [classes, selectedClassId]);

  function changeClass(value) {
    setStatuses({});
    setStatusesSelectionKey(null);
    setAttendanceLoadError('');
    setSelectedClassId(value);
  }

  function changeDate(value) {
    setStatuses({});
    setStatusesSelectionKey(null);
    setAttendanceLoadError('');
    setAttendanceDate(value);
  }

  async function handleSaveAll() {
    if (savingRef.current) return;
    if (!user?.id || !user?.schoolId) {
      setFeedback({ type: 'error', message: 'Authenticated user session is required.' });
      return;
    }
    if (!attendanceSelectionReady) {
      setFeedback({
        type: 'error',
        message: 'Wait for saved attendance to load successfully before saving.',
      });
      return;
    }
    if (!selectedClassId || classStudents.length === 0) {
      setFeedback({ type: 'error', message: 'Select a class with students to mark attendance.' });
      return;
    }

    const entries = classStudents.filter((s) => statuses[s.id]);
    if (entries.length === 0) {
      setFeedback({ type: 'error', message: 'Mark at least one student Present or Absent.' });
      return;
    }

    savingRef.current = true;
    setSaving(true);
    setFeedback({ type: '', message: '' });

    try {
      const entriesWithStatus = entries.map((student) => ({
        ...student,
        status: statuses[student.id],
      }));
      const batchResult = await saveAttendanceBatch({
        user,
        classId: selectedClassId,
        date: attendanceDate,
        entries: entriesWithStatus,
      });
      const { savedCount, failedCount, failures } = batchResult || {};
      if (
        !Number.isInteger(savedCount) || savedCount < 0 ||
        !Number.isInteger(failedCount) || failedCount < 0 ||
        !Array.isArray(failures) ||
        savedCount + failedCount !== entries.length ||
        failedCount !== failures.length
      ) {
        throw new Error('The local save returned an invalid result. Please retry.');
      }
      const failed = failures.map(
        (failure) => {
          const studentName = typeof failure?.studentName === 'string'
            ? failure.studentName
            : 'A student';
          const reason = typeof failure?.error === 'string'
            ? failure.error
            : 'Unknown save error';
          return `${studentName} (${reason})`;
        }
      );

      if (failedCount === 0) {
        setFeedback({
          type: 'success',
          message: `Saved all ${savedCount} attendance record(s) locally (Pending Sync).`,
        });
      } else if (savedCount > 0) {
        setFeedback({
          type: 'error',
          message: `Saved ${savedCount} of ${entries.length} attendance records locally; ${failedCount} failed: ${failed.join('; ')}. You can safely retry.`,
        });
      } else {
        setFeedback({
          type: 'error',
          message: `Saved 0 of ${entries.length} attendance records; all ${failedCount} failed: ${failed.join('; ')}. You can safely retry.`,
        });
      }
    } catch {
      setFeedback({
        type: 'error',
        message: 'Unable to save attendance locally. Please try again.',
      });
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <Card
        title="Mark Attendance"
        subtitle="Select a class and date to mark Present or Absent"
        action={<StatusBadge status="pending" />}
      >
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 mb-4">
          <div>
            <label htmlFor="class-select" className="block font-sans text-sm font-bold mb-1">
              Class
            </label>
            <select
              id="class-select"
              value={selectedClassId}
              onChange={(e) => changeClass(e.target.value)}
              disabled={saving}
              className="w-full min-h-[44px] rounded-lg border border-on-surface/20 bg-white px-3 py-2 font-sans text-sm"
            >
              <option value="">Select class</option>
              {classes.map((cls) => (
                <option key={cls.id} value={cls.id}>
                  {cls.name} {cls.section}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="attendance-date" className="block font-sans text-sm font-bold mb-1">
              Date (IST)
            </label>
            <input
              id="attendance-date"
              type="date"
              value={attendanceDate}
              onChange={(e) => changeDate(e.target.value)}
              disabled={saving}
              className="w-full min-h-[44px] rounded-lg border border-on-surface/20 bg-white px-3 py-2 font-mono text-sm"
            />
          </div>
        </div>

        {feedback.message && (
          <div
            role={feedback.type === 'error' ? 'alert' : 'status'}
            className={`mb-4 rounded-lg border px-3.5 py-2.5 font-sans text-sm ${
              feedback.type === 'error'
                ? 'border-error/30 bg-error/10 text-error'
                : 'border-primary/30 bg-primary/10 text-primary'
            }`}
          >
            {feedback.message}
          </div>
        )}

        {attendanceLoading && (
          <p role="status" className="mb-4 font-sans text-sm text-on-surface/75">
            Loading saved attendance...
          </p>
        )}
        {attendanceLoadError && (
          <div
            role="alert"
            className="mb-4 rounded-lg border border-error/30 bg-error/10 px-3.5 py-2.5 font-sans text-sm text-error"
          >
            <p>{attendanceLoadError}</p>
            <Button
              size="sm"
              variant="secondary"
              className="mt-2"
              disabled={saving}
              onClick={() => setAttendanceLoadAttempt((attempt) => attempt + 1)}
            >
              Retry loading saved attendance
            </Button>
          </div>
        )}

        {!rosterLoading && !rosterError && rosterIsCached && (
          <p role="status" className="mb-3 rounded-lg bg-warning/10 px-3 py-2 text-sm text-on-surface/80">
            Offline roster from this device. Class and student details may be out of date.
          </p>
        )}
        {rosterLoading ? (
          <p role="status" className="mb-4 font-sans text-sm text-on-surface/75">
            Loading class roster...
          </p>
        ) : rosterError ? (
          <p role="alert" className="mb-4 rounded-lg border border-error/30 bg-error/10 px-3.5 py-2.5 font-sans text-sm text-error">
            {rosterError}
          </p>
        ) : classStudents.length === 0 ? (
          <p className="mb-4 font-sans text-sm text-on-surface/75">
            No students are available for the selected class.
          </p>
        ) : (
          <ul className="mb-4 divide-y divide-on-surface/10">
            {classStudents.map((student) => {
              const current = statuses[student.id];
              return (
                <li key={student.id} className="flex items-center justify-between gap-3 py-3">
                  <div>
                    <p className="font-sans text-sm font-bold">{student.name}</p>
                    <p className="font-mono text-xs text-on-surface/70">
                      Roll: {student.rollNumber}
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <Button
                      size="sm"
                      variant={current === 'PRESENT' ? 'primary' : 'secondary'}
                      disabled={saving || !attendanceSelectionReady}
                      onClick={() =>
                        setStatuses((prev) => ({ ...prev, [student.id]: 'PRESENT' }))
                      }
                    >
                      Present
                    </Button>
                    <Button
                      size="sm"
                      variant={current === 'ABSENT' ? 'danger' : 'secondary'}
                      disabled={saving || !attendanceSelectionReady}
                      onClick={() =>
                        setStatuses((prev) => ({ ...prev, [student.id]: 'ABSENT' }))
                      }
                    >
                      Absent
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        <Button
          variant="primary"
          size="lg"
          onClick={handleSaveAll}
          disabled={
            saving ||
            rosterLoading ||
            Boolean(rosterError) ||
            !attendanceSelectionReady ||
            classStudents.length === 0
          }
        >
          {saving ? 'Saving...' : 'Save Attendance'}
        </Button>
      </Card>
    </div>
  );
}
