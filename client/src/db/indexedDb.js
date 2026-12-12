import { openDB } from 'idb';

export const DB_NAME = 'gramattend-db';
export const DB_VERSION = 4;
export const ATTENDANCE_STORE = 'attendance';
export const ROSTER_STORE = 'rosters';
export const SCHOOL_STUDENT_DATE_INDEX = 'schoolStudentDate';

export const SYNC_STATUSES = {
  PENDING: 'PENDING',
  SYNCING: 'SYNCING',
  SYNCED: 'SYNCED',
  FAILED_RETRYABLE: 'FAILED_RETRYABLE',
  FAILED_PERMANENT: 'FAILED_PERMANENT',
};

export const VALID_ATTENDANCE_STATUSES = ['PRESENT', 'ABSENT'];
const VALID_SYNC_STATUSES = Object.values(SYNC_STATUSES);
const ALLOWED_UPDATE_FIELDS = ['status', 'markedAt', 'syncStatus'];

const REQUIRED_INDEXES = [
  { name: 'schoolId', keyPath: 'schoolId' },
  { name: 'userId', keyPath: 'userId' },
  { name: 'studentId', keyPath: 'studentId' },
  { name: 'classId', keyPath: 'classId' },
  { name: 'date', keyPath: 'date' },
  { name: 'syncStatus', keyPath: 'syncStatus' },
  { name: 'userSchool', keyPath: ['userId', 'schoolId'] },
  { name: 'schoolStudentDate', keyPath: ['schoolId', 'studentId', 'date'] },
];

let dbPromise = null;

export async function runAttendanceWriteTransaction(db, operation) {
  const tx = db.transaction(ATTENDANCE_STORE, 'readwrite');
  const transactionDone = tx.done.then(
    () => null,
    (error) => error
  );

  try {
    const result = await operation(tx);
    const transactionError = await transactionDone;
    if (transactionError) {
      throw transactionError;
    }
    return result;
  } catch (error) {
    const transactionError = await transactionDone;
    if (transactionError && error?.name !== 'ConstraintError') {
      throw transactionError;
    }
    throw error;
  }
}

export class AttendanceDataIntegrityError extends Error {
  constructor(message) {
    super(message);
    this.name = 'AttendanceDataIntegrityError';
  }
}

export class AttendanceClassMismatchError extends Error {
  constructor(message) {
    super(message);
    this.name = 'AttendanceClassMismatchError';
  }
}

export function isValidCalendarDate(dateStr) {
  if (typeof dateStr !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    return false;
  }
  const [year, month, day] = dateStr.split('-').map(Number);
  const d = new Date(Date.UTC(year, month - 1, day));
  return d.getUTCFullYear() === year &&
    d.getUTCMonth() + 1 === month &&
    d.getUTCDate() === day;
}

export function findDuplicateAttendanceKeys(records) {
  const seen = new Map();
  const duplicates = [];

  for (const record of records) {
    if (!record?.schoolId || !record?.studentId || !record?.date) continue;
    const key = JSON.stringify([record.schoolId, record.studentId, record.date]);
    const ids = seen.get(key) || [];
    ids.push(record.clientRecordId || '<missing clientRecordId>');
    seen.set(key, ids);
  }

  for (const [key, ids] of seen.entries()) {
    if (ids.length > 1) {
      duplicates.push({ key: JSON.parse(key), ids });
    }
  }
  return duplicates;
}

function verifySafeUniqueIndexMigration(records) {
  const duplicates = findDuplicateAttendanceKeys(records);
  if (duplicates.length > 0) {
    const first = duplicates[0];
    throw new AttendanceDataIntegrityError(
      `Unsafe IndexedDB attendance migration: duplicate legacy records exist for schoolId=${first.key[0]}, studentId=${first.key[1]}, date=${first.key[2]} (${first.ids.length} records: ${first.ids.join(', ')}). Existing records were not changed.`
    );
  }
}

export async function initDB(version = DB_VERSION) {
  if (version === DB_VERSION && dbPromise) {
    return dbPromise;
  }

  if (version === DB_VERSION) {
    const preflightDb = await openDB(DB_NAME).catch(() => null);
    if (preflightDb?.objectStoreNames?.contains(ATTENDANCE_STORE)) {
      const records = await preflightDb.getAll(ATTENDANCE_STORE);
      preflightDb.close();
      verifySafeUniqueIndexMigration(records);
    } else if (preflightDb) {
      preflightDb.close();
    }
  }

  const promise = openDB(DB_NAME, version, {
    upgrade(db, oldVersion, _newVersion, transaction) {
      const store = db.objectStoreNames.contains(ATTENDANCE_STORE)
        ? transaction.objectStore(ATTENDANCE_STORE)
        : db.createObjectStore(ATTENDANCE_STORE, {
            keyPath: 'clientRecordId',
          });

      for (const idx of REQUIRED_INDEXES) {
        if (!store.indexNames.contains(idx.name)) {
          store.createIndex(idx.name, idx.keyPath, { unique: false });
        }
      }

      if (oldVersion < DB_VERSION) {
        if (store.indexNames.contains(SCHOOL_STUDENT_DATE_INDEX)) {
          if (!store.index(SCHOOL_STUDENT_DATE_INDEX).unique) {
            store.deleteIndex(SCHOOL_STUDENT_DATE_INDEX);
          }
        }
        if (!store.indexNames.contains(SCHOOL_STUDENT_DATE_INDEX)) {
          store.createIndex(
            SCHOOL_STUDENT_DATE_INDEX,
            ['schoolId', 'studentId', 'date'],
            { unique: true }
          );
        }
      }

      if (!db.objectStoreNames.contains(ROSTER_STORE)) {
        db.createObjectStore(ROSTER_STORE, { keyPath: ['userId', 'schoolId'] });
      }
    },
  }).then((db) => {
    db.addEventListener('versionchange', () => {
      db.close();
      if (dbPromise === promise) {
        dbPromise = null;
      }
    });
    return db;
  }).catch((error) => {
    if (version === DB_VERSION) {
      dbPromise = null;
    }
    throw error;
  });

  if (version === DB_VERSION) {
    dbPromise = promise;
  } else {
    dbPromise = null;
  }

  return promise;
}

function validateRoster(userId, schoolId, classes, students) {
  if (typeof userId !== 'string' || !userId.trim() || typeof schoolId !== 'string' || !schoolId.trim()) {
    throw new Error('Valid userId and schoolId are required to cache a roster.');
  }
  if (!Array.isArray(classes) || !Array.isArray(students)) {
    throw new Error('Roster classes and students must be arrays.');
  }
  const classIds = new Set();
  const normalizedClasses = classes.map((record, index) => {
    const id = typeof record?.id === 'string' ? record.id : record?._id;
    if (typeof id !== 'string' || !id.trim() || typeof record?.name !== 'string' ||
      !record.name.trim() || typeof record?.section !== 'string' || !record.section.trim()) {
      throw new Error(`Invalid cached roster class at index ${index}.`);
    }
    classIds.add(id);
    return { ...record, id };
  });
  const normalizedStudents = students.map((record, index) => {
    const id = typeof record?.id === 'string' ? record.id : record?._id;
    const classId = typeof record?.classId === 'string' ? record.classId : record?.classId?._id;
    if (typeof id !== 'string' || !id.trim() || typeof classId !== 'string' || !classId.trim() ||
      typeof record?.name !== 'string' || !record.name.trim() ||
      typeof record?.rollNumber !== 'string' || !record.rollNumber.trim() || !classIds.has(classId)) {
      throw new Error(`Invalid cached roster student at index ${index}.`);
    }
    return { ...record, id, classId };
  });
  return { userId: userId.trim(), schoolId: schoolId.trim(), classes: normalizedClasses, students: normalizedStudents };
}

export async function saveRoster(userId, schoolId, classes, students) {
  const roster = validateRoster(userId, schoolId, classes, students);
  const record = { ...roster, cachedAt: new Date().toISOString() };
  const db = await initDB();
  await db.put(ROSTER_STORE, record);
  return record;
}

export async function getCachedRoster(userId, schoolId) {
  if (typeof userId !== 'string' || !userId.trim() || typeof schoolId !== 'string' || !schoolId.trim()) return null;
  const db = await initDB();
  const cached = await db.get(ROSTER_STORE, [userId.trim(), schoolId.trim()]);
  if (!cached || typeof cached.cachedAt !== 'string') return null;
  try {
    return { ...validateRoster(userId, schoolId, cached.classes, cached.students), cachedAt: cached.cachedAt };
  } catch {
    return null;
  }
}

export function resetDBCache() {
  dbPromise = null;
}

function validateNewRecord(record) {
  if (!record || typeof record !== 'object') {
    throw new Error('Attendance record must be an object.');
  }

  const requiredFields = [
    'clientRecordId',
    'schoolId',
    'userId',
    'studentId',
    'classId',
    'date',
    'status',
  ];

  for (const field of requiredFields) {
    if (!record[field] || typeof record[field] !== 'string') {
      throw new Error(`Missing or invalid required field: ${field}`);
    }
  }

  if (!VALID_ATTENDANCE_STATUSES.includes(record.status)) {
    throw new Error(`Invalid attendance status: ${record.status}`);
  }
  if (!isValidCalendarDate(record.date)) {
    throw new Error(`Invalid calendar date: ${record.date}. Expected YYYY-MM-DD.`);
  }

  const syncStatus = record.syncStatus === undefined
    ? SYNC_STATUSES.PENDING
    : record.syncStatus;
  if (!VALID_SYNC_STATUSES.includes(syncStatus)) {
    throw new Error(`Invalid syncStatus: ${syncStatus}`);
  }
  if (syncStatus !== SYNC_STATUSES.PENDING) {
    throw new Error('New attendance records must start with syncStatus=PENDING.');
  }

  return {
    clientRecordId: record.clientRecordId,
    schoolId: record.schoolId,
    userId: record.userId,
    studentId: record.studentId,
    classId: record.classId,
    date: record.date,
    status: record.status,
    markedAt: record.markedAt || new Date().toISOString(),
    syncStatus,
  };
}

export async function addAttendanceRecord(record) {
  const normalized = validateNewRecord(record);
  const db = await initDB();
  return runAttendanceWriteTransaction(db, async (tx) => {
    const existingMatches = await tx.store
      .index(SCHOOL_STUDENT_DATE_INDEX)
      .getAll([normalized.schoolId, normalized.studentId, normalized.date]);

    if (existingMatches.length > 1) {
      throw new AttendanceDataIntegrityError(
        `Data integrity error: multiple attendance records exist for schoolId=${normalized.schoolId}, studentId=${normalized.studentId}, date=${normalized.date}.`
      );
    }
    if (existingMatches.length === 1) {
      const existing = existingMatches[0];
      if (existing.userId !== normalized.userId) {
        throw new Error(
          'Attendance for this student and date was already recorded by another user on this device.'
        );
      }
      throw new AttendanceDataIntegrityError(
        'Duplicate attendance record: this student already has attendance for this school and date.'
      );
    }

    await tx.store.add(normalized);
    return normalized;
  });
}

export async function getAttendanceById(clientRecordId) {
  if (!clientRecordId) return undefined;
  const db = await initDB();
  return db.get(ATTENDANCE_STORE, clientRecordId);
}

export async function getAttendanceForUserAndSchool(userId, schoolId) {
  if (!userId || !schoolId) return [];
  const db = await initDB();
  return db.getAllFromIndex(ATTENDANCE_STORE, 'userSchool', [userId, schoolId]);
}

export async function setAttendanceSyncStatus({
  clientRecordId,
  userId,
  schoolId,
  syncStatus,
  errorMessage = '',
  allowPermanentRetry = false,
}) {
  if (!clientRecordId || !userId || !schoolId || !VALID_SYNC_STATUSES.includes(syncStatus)) {
    throw new Error('A record ID, user, school, and valid sync status are required.');
  }
  if (typeof errorMessage !== 'string') {
    throw new TypeError('Sync error message must be a string.');
  }

  const db = await initDB();
  return runAttendanceWriteTransaction(db, async (tx) => {
    const existing = await tx.store.get(clientRecordId);
    if (!existing || existing.userId !== userId || existing.schoolId !== schoolId) {
      throw new Error('Attendance record not found for this account.');
    }

    const canStartSync =
      (existing.syncStatus === SYNC_STATUSES.PENDING ||
        existing.syncStatus === SYNC_STATUSES.FAILED_RETRYABLE ||
        (allowPermanentRetry && existing.syncStatus === SYNC_STATUSES.FAILED_PERMANENT)) &&
      syncStatus === SYNC_STATUSES.SYNCING;
    const canFinishSync = existing.syncStatus === SYNC_STATUSES.SYNCING && [
      SYNC_STATUSES.SYNCED,
      SYNC_STATUSES.FAILED_RETRYABLE,
      SYNC_STATUSES.FAILED_PERMANENT,
    ].includes(syncStatus);
    if (!canStartSync && !canFinishSync) {
      throw new Error(`Invalid attendance sync transition: ${existing.syncStatus} → ${syncStatus}.`);
    }

    const updated = {
      ...existing,
      syncStatus,
      syncError: syncStatus === SYNC_STATUSES.SYNCED ? '' : errorMessage.slice(0, 300),
      ...(syncStatus === SYNC_STATUSES.SYNCED ? { syncedAt: new Date().toISOString() } : {}),
    };
    await tx.store.put(updated);
    return updated;
  });
}

export async function applyServerAttendanceCorrection({ clientRecordId, userId, schoolId, status }) {
  if (
    !clientRecordId ||
    !userId ||
    !schoolId ||
    !VALID_ATTENDANCE_STATUSES.includes(status)
  ) {
    throw new Error('A record ID, user, school, and valid attendance status are required.');
  }

  const db = await initDB();
  return runAttendanceWriteTransaction(db, async (tx) => {
    const existing = await tx.store.get(clientRecordId);
    if (!existing || existing.userId !== userId || existing.schoolId !== schoolId) {
      throw new Error('Attendance record not found for this account.');
    }
    if (existing.syncStatus !== SYNC_STATUSES.SYNCED) {
      throw new Error('Only server-confirmed attendance can be updated from a correction.');
    }
    const updated = { ...existing, status };
    await tx.store.put(updated);
    return updated;
  });
}

export async function updateAttendanceRecord(clientRecordId, updates) {
  if (!clientRecordId || !updates || typeof updates !== 'object' || Array.isArray(updates)) {
    throw new Error('Invalid update arguments.');
  }

  for (const key of Object.keys(updates)) {
    if (!ALLOWED_UPDATE_FIELDS.includes(key)) {
      throw new Error(`Field "${key}" cannot be modified.`);
    }
  }

  if (
    updates.status !== undefined &&
    !VALID_ATTENDANCE_STATUSES.includes(updates.status)
  ) {
    throw new Error(`Invalid attendance status: ${updates.status}`);
  }

  if (updates.syncStatus !== undefined) {
    if (!VALID_SYNC_STATUSES.includes(updates.syncStatus)) {
      throw new Error(`Invalid syncStatus: ${updates.syncStatus}`);
    }
    if (
      updates.syncStatus !== SYNC_STATUSES.PENDING &&
      updates.syncStatus !== SYNC_STATUSES.FAILED_RETRYABLE
    ) {
      throw new Error('Cannot set a protected syncStatus through generic update.');
    }
  }

  const db = await initDB();
  return runAttendanceWriteTransaction(db, async (tx) => {
    const existing = await tx.store.get(clientRecordId);

    if (!existing) {
      throw new Error(`Attendance record not found: ${clientRecordId}`);
    }
    if (
      existing.syncStatus === SYNC_STATUSES.SYNCED ||
      existing.syncStatus === SYNC_STATUSES.SYNCING ||
      existing.syncStatus === SYNC_STATUSES.FAILED_PERMANENT
    ) {
      throw new Error(`Attendance record is protected with syncStatus=${existing.syncStatus}.`);
    }

    const updated = {
      ...existing,
      ...updates,
      clientRecordId: existing.clientRecordId,
      userId: existing.userId,
      schoolId: existing.schoolId,
      studentId: existing.studentId,
      classId: existing.classId,
      date: existing.date,
    };

    await tx.store.put(updated);
    return updated;
  });
}

export async function deleteAttendanceRecord(clientRecordId, userId, schoolId) {
  if (!clientRecordId || !userId || !schoolId) {
    throw new Error('clientRecordId, userId, and schoolId are required to delete a record.');
  }

  const db = await initDB();
  return runAttendanceWriteTransaction(db, async (tx) => {
    const existing = await tx.store.get(clientRecordId);

    if (!existing) {
      throw new Error(`Attendance record not found: ${clientRecordId}`);
    }

    if (existing.userId !== userId || existing.schoolId !== schoolId) {
      throw new Error('Unauthorized: record does not belong to this user and school.');
    }

    await tx.store.delete(clientRecordId);
    return { deleted: true, clientRecordId };
  });
}

export async function getPendingAttendance(userId, schoolId) {
  const records = await getAttendanceForUserAndSchool(userId, schoolId);
  return records.filter((rec) => rec.syncStatus === SYNC_STATUSES.PENDING);
}

export async function upsertLocalAttendance({
  clientRecordId,
  schoolId,
  userId,
  studentId,
  classId,
  date,
  status,
  markedAt,
  syncStatus,
}) {
  if (!schoolId || !userId || !studentId || !classId || !date) {
    throw new Error('schoolId, userId, studentId, classId, and date are required.');
  }
  if (!VALID_ATTENDANCE_STATUSES.includes(status)) {
    throw new Error(`Invalid attendance status: ${status}`);
  }
  if (!isValidCalendarDate(date)) {
    throw new Error(`Invalid calendar date: ${date}. Expected YYYY-MM-DD.`);
  }
  if (syncStatus !== undefined && syncStatus !== SYNC_STATUSES.PENDING) {
    throw new Error('New attendance records must start with syncStatus=PENDING.');
  }

  const db = await initDB();
  return runAttendanceWriteTransaction(db, async (tx) => {
    const existingMatches = await tx.store
      .index(SCHOOL_STUDENT_DATE_INDEX)
      .getAll([schoolId, studentId, date]);

    if (existingMatches.length > 1) {
      throw new AttendanceDataIntegrityError(
        `Data integrity error: multiple attendance records exist for schoolId=${schoolId}, studentId=${studentId}, date=${date}.`
      );
    }

    if (existingMatches.length > 0) {
      const existing = existingMatches[0];
      if (existing.userId !== userId) {
        throw new Error(
          'Attendance for this student and date was already recorded by another user on this device.'
        );
      }
      if (existing.classId !== classId) {
        throw new AttendanceClassMismatchError(
          `Class mismatch: existing attendance belongs to classId=${existing.classId}, not requested classId=${classId}. Historical classId cannot be changed.`
        );
      }

      if (
        existing.syncStatus === SYNC_STATUSES.PENDING ||
        existing.syncStatus === SYNC_STATUSES.FAILED_RETRYABLE
      ) {
        const updated = {
          ...existing,
          status,
          markedAt: markedAt || new Date().toISOString(),
          syncStatus: SYNC_STATUSES.PENDING,
        };
        await tx.store.put(updated);
        return updated;
      }

      throw new Error(
        `Attendance for this student and date is protected and cannot be overwritten (syncStatus=${existing.syncStatus}).`
      );
    }

    const newRecord = validateNewRecord({
      clientRecordId: clientRecordId || crypto.randomUUID(),
      schoolId,
      userId,
      studentId,
      classId,
      date,
      status,
      markedAt: markedAt || new Date().toISOString(),
      syncStatus: SYNC_STATUSES.PENDING,
    });

    await tx.store.add(newRecord);
    return newRecord;
  });
}
