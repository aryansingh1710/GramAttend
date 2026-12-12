import {
  getAttendanceForUserAndSchool,
  upsertLocalAttendance,
  SYNC_STATUSES,
  VALID_ATTENDANCE_STATUSES,
  isValidCalendarDate,
} from '../db/indexedDb.js';

export function getKolkataDateString(date = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

export { isValidCalendarDate };

export async function getLocalAttendanceForClassDate(user, classId, date) {
  if (!user?.id || !user?.schoolId || !classId || !date) {
    return [];
  }
  const records = await getAttendanceForUserAndSchool(user.id, user.schoolId);
  return records.filter((rec) => rec.classId === classId && rec.date === date);
}

export async function getAttendanceSummary(user, filters = {}) {
  const userId = typeof user?.id === 'string' ? user.id.trim() : '';
  const schoolId = typeof user?.schoolId === 'string' ? user.schoolId.trim() : '';
  if (!userId || !schoolId) {
    throw new Error('Authenticated user and school context are required.');
  }

  const scopedRecords = await getAttendanceForUserAndSchool(userId, schoolId);
  const records = scopedRecords.filter((record) =>
    (filters.classId == null || record.classId === filters.classId) &&
    (filters.date == null || record.date === filters.date)
  );

  let latestTimestamp = Number.NEGATIVE_INFINITY;
  let lastSavedAt = null;
  for (const record of records) {
    if (typeof record.markedAt !== 'string' || !record.markedAt.trim()) continue;
    const timestamp = Date.parse(record.markedAt);
    if (Number.isFinite(timestamp) && timestamp > latestTimestamp) {
      latestTimestamp = timestamp;
      lastSavedAt = record.markedAt;
    }
  }

  return {
    total: records.length,
    pendingCount: records.filter((record) => record.syncStatus === SYNC_STATUSES.PENDING).length,
    syncingCount: records.filter((record) => record.syncStatus === SYNC_STATUSES.SYNCING).length,
    syncedCount: records.filter((record) => record.syncStatus === SYNC_STATUSES.SYNCED).length,
    failedRetryableCount: records.filter((record) => record.syncStatus === SYNC_STATUSES.FAILED_RETRYABLE).length,
    failedPermanentCount: records.filter((record) => record.syncStatus === SYNC_STATUSES.FAILED_PERMANENT).length,
    lastSavedAt,
  };
}

export async function saveOfflineAttendance({ user, classId, studentId, date, status }) {
  if (!user?.id || !user?.schoolId) {
    throw new Error('Authenticated user and school context are required.');
  }
  if (!classId || !studentId || !date) {
    throw new Error('Class, student, and attendance date are required.');
  }
  if (!isValidCalendarDate(date)) {
    throw new Error(`Invalid calendar date: ${date}. Expected YYYY-MM-DD.`);
  }
  if (!VALID_ATTENDANCE_STATUSES.includes(status)) {
    throw new Error(`Invalid attendance status: ${status}`);
  }

  return upsertLocalAttendance({
    schoolId: user.schoolId,
    userId: user.id,
    classId,
    studentId,
    date,
    status,
  });
}

export async function saveAttendanceBatch({
  user,
  classId,
  date,
  entries,
  saveOne = saveOfflineAttendance,
}) {
  const batchEntries = entries === undefined ? [] : entries;
  if (!Array.isArray(batchEntries)) {
    throw new TypeError('Attendance batch entries must be an array.');
  }
  if (typeof saveOne !== 'function') {
    throw new TypeError('Attendance batch save operation must be a function.');
  }

  let savedCount = 0;
  const failures = [];
  const idCounts = new Map();

  for (const entry of batchEntries) {
    if (entry && typeof entry === 'object' && !Array.isArray(entry) &&
      typeof entry.id === 'string' && entry.id.trim()) {
      const studentId = entry.id.trim();
      idCounts.set(studentId, (idCounts.get(studentId) || 0) + 1);
    }
  }

  for (let index = 0; index < batchEntries.length; index += 1) {
    const entry = batchEntries[index];
    let validationError = '';

    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      validationError = 'Attendance entry must be an object.';
    } else if (typeof entry.id !== 'string' || !entry.id.trim()) {
      validationError = 'Attendance entry must have a valid student id.';
    } else if (!VALID_ATTENDANCE_STATUSES.includes(entry.status)) {
      validationError = `Invalid attendance status: ${entry.status}`;
    } else if (idCounts.get(entry.id.trim()) > 1) {
      validationError =
        'Duplicate student id in attendance batch; no record was saved for this student.';
    }

    if (validationError) {
      failures.push({
        studentId: entry && typeof entry === 'object' ? entry.id || null : null,
        studentName:
          entry && typeof entry.name === 'string' && entry.name.trim()
            ? entry.name
            : entry?.id || `Entry ${index + 1}`,
        error: validationError,
      });
      continue;
    }

    try {
      await saveOne({
        user,
        classId,
        studentId: entry.id.trim(),
        date,
        status: entry.status,
      });
      savedCount += 1;
    } catch (error) {
      failures.push({
        studentId: entry.id.trim(),
        studentName: entry.name || entry.id,
        error: error?.message || String(error),
      });
    }
  }

  return {
    totalCount: batchEntries.length,
    savedCount,
    failedCount: failures.length,
    failures,
  };
}
