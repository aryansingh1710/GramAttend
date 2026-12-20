import { syncAttendanceRecords } from '../api/attendanceApi';
import {
  getAttendanceForUserAndSchool,
  setAttendanceSyncStatus,
  SYNC_STATUSES,
} from '../db/indexedDb';

const BATCH_SIZE = 100;
const DUPLICATE_ATTENDANCE_ERROR = 'Attendance already exists for this student and date.';
const activeSyncs = new Map();

export function syncAttendanceNow(user, { retryDuplicateConflicts = false } = {}) {
  if (user?.role !== 'TEACHER') {
    return Promise.reject(new Error('Only an authenticated teacher can sync attendance.'));
  }
  if (!user?.id || !user?.schoolId) {
    return Promise.reject(new Error('Authenticated user and school context are required to sync attendance.'));
  }
  const key = JSON.stringify([user.id, user.schoolId]);
  if (activeSyncs.has(key)) return activeSyncs.get(key);

  const activeSync = performSync(user, { retryDuplicateConflicts }).finally(() => {
    activeSyncs.delete(key);
  });
  activeSyncs.set(key, activeSync);
  return activeSync;
}

async function performSync(user, { retryDuplicateConflicts }) {
  const records = await getAttendanceForUserAndSchool(user.id, user.schoolId);
  const interrupted = records.filter((record) => record.syncStatus === SYNC_STATUSES.SYNCING);
  for (const record of interrupted) {
    await setAttendanceSyncStatus({
      clientRecordId: record.clientRecordId,
      userId: user.id,
      schoolId: user.schoolId,
      syncStatus: SYNC_STATUSES.FAILED_RETRYABLE,
      errorMessage: 'A previous sync was interrupted. This record will be retried.',
    });
  }

  const queue = records.filter((record) =>
    record.syncStatus === SYNC_STATUSES.PENDING ||
    record.syncStatus === SYNC_STATUSES.FAILED_RETRYABLE ||
    record.syncStatus === SYNC_STATUSES.SYNCING ||
    (retryDuplicateConflicts &&
      record.syncStatus === SYNC_STATUSES.FAILED_PERMANENT &&
      record.syncError === DUPLICATE_ATTENDANCE_ERROR)
  );
  const summary = { total: queue.length, synced: 0, retryable: 0, permanent: 0 };

  for (let offset = 0; offset < queue.length; offset += BATCH_SIZE) {
    const batch = queue.slice(offset, offset + BATCH_SIZE);
    const claimed = [];
    for (const record of batch) {
      try {
        await setAttendanceSyncStatus({
          clientRecordId: record.clientRecordId,
          userId: user.id,
          schoolId: user.schoolId,
          syncStatus: SYNC_STATUSES.SYNCING,
          allowPermanentRetry: retryDuplicateConflicts && record.syncStatus === SYNC_STATUSES.FAILED_PERMANENT,
        });
        claimed.push(record);
      } catch {
        // A record changed after the queue was read; leave it for the next sync attempt.
      }
    }
    if (!claimed.length) continue;

    const payload = claimed.map(({ clientRecordId, studentId, classId, date, status, markedAt }) => ({
      clientRecordId,
      studentId,
      classId,
      date,
      status,
      markedAt,
    }));
    let results;
    try {
      results = await syncAttendanceRecords(payload);
    } catch (error) {
      const reason = error?.response?.data?.message || error?.message || 'Could not reach the server.';
      for (const record of claimed) {
        await setAttendanceSyncStatus({
          clientRecordId: record.clientRecordId,
          userId: user.id,
          schoolId: user.schoolId,
          syncStatus: SYNC_STATUSES.FAILED_RETRYABLE,
          errorMessage: reason,
        });
        summary.retryable += 1;
      }
      continue;
    }

    const byId = new Map(results.map((result) => [result.clientRecordId, result]));
    for (const record of claimed) {
      const result = byId.get(record.clientRecordId);
      const syncStatus = result?.outcome === 'synced'
        ? SYNC_STATUSES.SYNCED
        : result?.permanent
          ? SYNC_STATUSES.FAILED_PERMANENT
          : SYNC_STATUSES.FAILED_RETRYABLE;
      await setAttendanceSyncStatus({
        clientRecordId: record.clientRecordId,
        userId: user.id,
        schoolId: user.schoolId,
        syncStatus,
        errorMessage: result?.message || (result ? '' : 'No server acknowledgement was received.'),
      });
      if (syncStatus === SYNC_STATUSES.SYNCED) summary.synced += 1;
      else if (syncStatus === SYNC_STATUSES.FAILED_PERMANENT) summary.permanent += 1;
      else summary.retryable += 1;
    }
  }
  return summary;
}
