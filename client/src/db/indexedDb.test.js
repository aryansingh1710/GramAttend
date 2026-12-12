import 'fake-indexeddb/auto';
import { openDB, deleteDB } from 'idb';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  ATTENDANCE_STORE,
  ROSTER_STORE,
  DB_NAME,
  DB_VERSION,
  SCHOOL_STUDENT_DATE_INDEX,
  SYNC_STATUSES,
  addAttendanceRecord,
  applyServerAttendanceCorrection,
  deleteAttendanceRecord,
  initDB,
  resetDBCache,
  updateAttendanceRecord,
  setAttendanceSyncStatus,
  upsertLocalAttendance,
  findDuplicateAttendanceKeys,
  runAttendanceWriteTransaction,
  saveRoster,
  getCachedRoster,
} from './indexedDb';

const base = {
  schoolId: 'school-1',
  userId: 'user-1',
  studentId: 'student-1',
  classId: 'class-1',
  date: '2026-12-10',
  status: 'PRESENT',
};

async function putRaw(record) {
  const db = await initDB();
  await db.put(ATTENDANCE_STORE, record);
  db.close();
  resetDBCache();
}

async function clearDatabase() {
  resetDBCache();
  await deleteDB(DB_NAME).catch(() => {});
}

beforeEach(clearDatabase);
afterEach(clearDatabase);

describe('IndexedDB attendance uniqueness', () => {
  it('applies an admin-confirmed correction only to the matching synced account record', async () => {
    const record = await upsertLocalAttendance(base);
    await setAttendanceSyncStatus({
      clientRecordId: record.clientRecordId,
      userId: base.userId,
      schoolId: base.schoolId,
      syncStatus: SYNC_STATUSES.SYNCING,
    });
    await setAttendanceSyncStatus({
      clientRecordId: record.clientRecordId,
      userId: base.userId,
      schoolId: base.schoolId,
      syncStatus: SYNC_STATUSES.SYNCED,
    });

    const corrected = await applyServerAttendanceCorrection({
      clientRecordId: record.clientRecordId,
      userId: base.userId,
      schoolId: base.schoolId,
      status: 'ABSENT',
    });
    expect(corrected).toMatchObject({ status: 'ABSENT', syncStatus: SYNC_STATUSES.SYNCED });
    await expect(applyServerAttendanceCorrection({
      clientRecordId: record.clientRecordId,
      userId: 'another-user',
      schoolId: base.schoolId,
      status: 'PRESENT',
    })).rejects.toThrow(/not found for this account/i);
  });

  it('does not apply server corrections to unsynced local records', async () => {
    const record = await upsertLocalAttendance(base);
    await expect(applyServerAttendanceCorrection({
      clientRecordId: record.clientRecordId,
      userId: base.userId,
      schoolId: base.schoolId,
      status: 'ABSENT',
    })).rejects.toThrow(/only server-confirmed attendance/i);
  });

  it('allows a pending record to be claimed and only marks it synced after acknowledgement', async () => {
    const record = await upsertLocalAttendance(base);
    const syncing = await setAttendanceSyncStatus({
      clientRecordId: record.clientRecordId,
      userId: base.userId,
      schoolId: base.schoolId,
      syncStatus: SYNC_STATUSES.SYNCING,
    });
    expect(syncing.syncStatus).toBe(SYNC_STATUSES.SYNCING);
    expect(syncing.syncedAt).toBeUndefined();

    const synced = await setAttendanceSyncStatus({
      clientRecordId: record.clientRecordId,
      userId: base.userId,
      schoolId: base.schoolId,
      syncStatus: SYNC_STATUSES.SYNCED,
    });
    expect(synced.syncStatus).toBe(SYNC_STATUSES.SYNCED);
    expect(Number.isFinite(Date.parse(synced.syncedAt))).toBe(true);
    expect(synced.syncError).toBe('');
  });

  it('rejects sync transitions for a different account and invalid state changes', async () => {
    const record = await upsertLocalAttendance(base);
    await expect(setAttendanceSyncStatus({
      clientRecordId: record.clientRecordId,
      userId: 'user-2',
      schoolId: base.schoolId,
      syncStatus: SYNC_STATUSES.SYNCING,
    })).rejects.toThrow(/not found for this account/i);
    await expect(setAttendanceSyncStatus({
      clientRecordId: record.clientRecordId,
      userId: base.userId,
      schoolId: base.schoolId,
      syncStatus: SYNC_STATUSES.SYNCED,
    })).rejects.toThrow(/invalid attendance sync transition/i);
  });

  it('retains retry details, but clears them after a later server acknowledgement', async () => {
    const record = await upsertLocalAttendance(base);
    await setAttendanceSyncStatus({
      clientRecordId: record.clientRecordId,
      userId: base.userId,
      schoolId: base.schoolId,
      syncStatus: SYNC_STATUSES.SYNCING,
    });
    const failed = await setAttendanceSyncStatus({
      clientRecordId: record.clientRecordId,
      userId: base.userId,
      schoolId: base.schoolId,
      syncStatus: SYNC_STATUSES.FAILED_RETRYABLE,
      errorMessage: 'Temporary server issue.',
    });
    expect(failed.syncError).toBe('Temporary server issue.');

    await setAttendanceSyncStatus({
      clientRecordId: record.clientRecordId,
      userId: base.userId,
      schoolId: base.schoolId,
      syncStatus: SYNC_STATUSES.SYNCING,
    });
    const synced = await setAttendanceSyncStatus({
      clientRecordId: record.clientRecordId,
      userId: base.userId,
      schoolId: base.schoolId,
      syncStatus: SYNC_STATUSES.SYNCED,
    });
    expect(synced.syncError).toBe('');
  });

  it('saves, reads, updates, and isolates roster caches by user and school', async () => {
    const classes = [{ id: 'class-1', name: 'Grade 5', section: 'A' }];
    const students = [{ id: 'student-1', name: 'Asha', rollNumber: '1', classId: 'class-1' }];
    await saveRoster('user-1', 'school-1', classes, students);
    expect(await getCachedRoster('user-1', 'school-1')).toMatchObject({ classes, students });
    expect(await getCachedRoster('user-2', 'school-1')).toBeNull();
    expect(await getCachedRoster('user-1', 'school-2')).toBeNull();

    const refreshed = [{ id: 'class-2', name: 'Grade 6', section: 'B' }];
    await saveRoster('user-1', 'school-1', refreshed, []);
    const result = await getCachedRoster('user-1', 'school-1');
    expect(result.classes).toEqual(refreshed);
    expect(result.students).toEqual([]);
    expect(result.cachedAt).toBeTruthy();
  });

  it('accepts empty rosters and rejects malformed rosters', async () => {
    await expect(saveRoster('user-1', 'school-1', [], [])).resolves.toMatchObject({ classes: [], students: [] });
    await expect(saveRoster('user-1', 'school-1', [{ id: 'c', name: 'Grade' }], [])).rejects.toThrow(/Invalid cached roster class/);
    await expect(saveRoster('user-1', 'school-1', [{ id: 'c', name: 'Grade', section: 'A' }], [
      { id: 's', name: 'Student', rollNumber: '1', classId: 'missing' },
    ])).rejects.toThrow(/Invalid cached roster student/);
    const db = await initDB();
    await db.put(ROSTER_STORE, { userId: 'user-1', schoolId: 'school-1', classes: null, students: [], cachedAt: new Date().toISOString() });
    expect(await getCachedRoster('user-1', 'school-1')).toBeNull();
  });

  it('preserves attendance records when upgrading to the roster store version', async () => {
    const legacy = await openDB(DB_NAME, 3, {
      upgrade(db) {
        const store = db.createObjectStore(ATTENDANCE_STORE, { keyPath: 'clientRecordId' });
        for (const name of ['schoolId', 'userId', 'studentId', 'classId', 'date', 'syncStatus']) {
          store.createIndex(name, name);
        }
        store.createIndex('userSchool', ['userId', 'schoolId']);
        store.createIndex(SCHOOL_STUDENT_DATE_INDEX, ['schoolId', 'studentId', 'date']);
      },
    });
    const record = { ...base, clientRecordId: 'preserved-upgrade', syncStatus: SYNC_STATUSES.PENDING, markedAt: new Date().toISOString() };
    await legacy.add(ATTENDANCE_STORE, record);
    legacy.close();
    const db = await initDB();
    expect(db.objectStoreNames.contains(ATTENDANCE_STORE)).toBe(true);
    expect(db.objectStoreNames.contains(ROSTER_STORE)).toBe(true);
    expect(await db.get(ATTENDANCE_STORE, 'preserved-upgrade')).toEqual(record);
  });

  it('accepts a new record with PENDING sync status', async () => {
    const record = await addAttendanceRecord({
      ...base,
      clientRecordId: 'pending',
      syncStatus: SYNC_STATUSES.PENDING,
    });
    expect(record.syncStatus).toBe(SYNC_STATUSES.PENDING);
  });

  it.each([
    SYNC_STATUSES.SYNCED,
    SYNC_STATUSES.SYNCING,
    SYNC_STATUSES.FAILED_RETRYABLE,
    SYNC_STATUSES.FAILED_PERMANENT,
  ])('rejects new records with %s sync status', async (syncStatus) => {
    await expect(addAttendanceRecord({
      ...base,
      clientRecordId: `invalid-${syncStatus}`,
      syncStatus,
    })).rejects.toThrow(/must start with syncStatus=PENDING/i);
    await expect(upsertLocalAttendance({
      ...base,
      studentId: `student-${syncStatus}`,
      syncStatus,
    })).rejects.toThrow(/must start with syncStatus=PENDING/i);
  });

  it('rejects duplicate insertion through addAttendanceRecord', async () => {
    await addAttendanceRecord({ ...base, clientRecordId: 'one' });
    await expect(
      addAttendanceRecord({ ...base, clientRecordId: 'two' })
    ).rejects.toThrow(/Duplicate attendance record|another user/i);
  });

  it('rejects a duplicate clientRecordId without changing the existing record', async () => {
    const original = await addAttendanceRecord({ ...base, clientRecordId: 'same-id' });
    await expect(addAttendanceRecord({
      ...base,
      studentId: 'student-2',
      clientRecordId: 'same-id',
    })).rejects.toMatchObject({ name: 'ConstraintError' });
    const db = await initDB();
    expect(await db.get(ATTENDANCE_STORE, 'same-id')).toEqual(original);
  });

  it('enforces the unique compound index at the IndexedDB constraint boundary', async () => {
    const db = await initDB();
    const first = {
      ...base,
      clientRecordId: 'index-first',
      syncStatus: SYNC_STATUSES.PENDING,
    };
    const duplicate = {
      ...base,
      clientRecordId: 'index-duplicate',
      syncStatus: SYNC_STATUSES.PENDING,
    };
    await db.add(ATTENDANCE_STORE, first);
    await expect(db.add(ATTENDANCE_STORE, duplicate))
      .rejects.toMatchObject({ name: 'ConstraintError' });
    expect(await db.get(ATTENDANCE_STORE, 'index-first')).toEqual(first);
    expect(await db.get(ATTENDANCE_STORE, 'index-duplicate')).toBeUndefined();
  });

  it('does not report success when a write transaction aborts', async () => {
    await addAttendanceRecord({ ...base, clientRecordId: 'occupied-id' });
    await expect(addAttendanceRecord({
      ...base,
      studentId: 'student-2',
      clientRecordId: 'occupied-id',
    })).rejects.toMatchObject({ name: 'ConstraintError' });
  });

  it('propagates an explicit transaction abort from runAttendanceWriteTransaction', async () => {
    const abortError = new DOMException('The transaction was aborted.', 'AbortError');
    const db = {
      transaction: () => ({
        done: Promise.reject(abortError),
        store: { add: async () => 'request-result' },
      }),
    };

    await expect(runAttendanceWriteTransaction(db, (tx) => tx.store.add()))
      .rejects.toBe(abortError);
  });

  it('preserves a request ConstraintError when the transaction aborts', async () => {
    const constraintError = new DOMException('Unique key conflict.', 'ConstraintError');
    const abortError = new DOMException('The transaction was aborted.', 'AbortError');
    const db = {
      transaction: () => ({
        done: Promise.reject(abortError),
        store: { add: async () => { throw constraintError; } },
      }),
    };

    await expect(runAttendanceWriteTransaction(db, (tx) => tx.store.add()))
      .rejects.toBe(constraintError);
  });

  it('returns a result only after a successful transaction completes', async () => {
    const db = {
      transaction: () => ({
        done: Promise.resolve(),
        store: { add: async () => 'saved' },
      }),
    };

    await expect(runAttendanceWriteTransaction(db, (tx) => tx.store.add()))
      .resolves.toBe('saved');
  });

  it('preserves existing records after failed writes', async () => {
    const original = await addAttendanceRecord({ ...base, clientRecordId: 'occupied-id' });
    const db = await initDB();
    await expect(addAttendanceRecord({
      ...base,
      studentId: 'student-2',
      clientRecordId: 'occupied-id',
    })).rejects.toMatchObject({ name: 'ConstraintError' });
    expect(await db.get(ATTENDANCE_STORE, 'occupied-id')).toEqual(original);
    expect(await db.count(ATTENDANCE_STORE)).toBe(1);
  });

  it('serializes concurrent duplicate upsert calls', async () => {
    const args = { ...base };
    const results = await Promise.all([
      upsertLocalAttendance(args),
      upsertLocalAttendance(args),
    ]);
    expect(results).toHaveLength(2);
    const db = await initDB();
    expect(await db.countFromIndex(
      ATTENDANCE_STORE,
      'schoolStudentDate',
      [base.schoolId, base.studentId, base.date]
    )).toBe(1);
  });

  it('deletes only after the transaction completes successfully', async () => {
    await addAttendanceRecord({ ...base, clientRecordId: 'delete-success' });
    await expect(deleteAttendanceRecord(
      'delete-success',
      base.userId,
      base.schoolId
    )).resolves.toEqual({ deleted: true, clientRecordId: 'delete-success' });
    const db = await initDB();
    expect(await db.get(ATTENDANCE_STORE, 'delete-success')).toBeUndefined();
  });

  it('rejects deleting a missing record without reporting success', async () => {
    await expect(deleteAttendanceRecord('missing', base.userId, base.schoolId))
      .rejects.toThrow(/not found/i);
  });

  it('reports multiple existing matching records', async () => {
    const duplicates = findDuplicateAttendanceKeys([
      { ...base, clientRecordId: 'a' },
      { ...base, clientRecordId: 'b' },
    ]);
    expect(duplicates).toHaveLength(1);
    expect(duplicates[0].ids).toEqual(['a', 'b']);
  });

  it('rejects an existing classId mismatch', async () => {
    await addAttendanceRecord({ ...base, clientRecordId: 'a' });
    await expect(upsertLocalAttendance({ ...base, classId: 'class-2' }))
      .rejects.toThrow(/Class mismatch/i);
  });

  it('rejects invalid dates at the direct database boundary', async () => {
    await expect(addAttendanceRecord({
      ...base,
      clientRecordId: 'bad',
      date: '2026-02-30',
    })).rejects.toThrow(/Invalid calendar date/);
    await expect(upsertLocalAttendance({ ...base, date: '2026-13-01' }))
      .rejects.toThrow(/Invalid calendar date/);
    await expect(upsertLocalAttendance({ ...base, date: '12/10/2026' }))
      .rejects.toThrow(/Invalid calendar date/);
  });

  it.each([
    SYNC_STATUSES.SYNCED,
    SYNC_STATUSES.SYNCING,
    SYNC_STATUSES.FAILED_PERMANENT,
  ])('protects existing %s records', async (syncStatus) => {
    await putRaw({ ...base, clientRecordId: 'locked', syncStatus, markedAt: 'old' });
    await expect(upsertLocalAttendance({ ...base, status: 'ABSENT' }))
      .rejects.toThrow(/protected|cannot be overwritten/i);
  });

  it('prevents duplicate records from another user', async () => {
    await addAttendanceRecord({ ...base, clientRecordId: 'one', userId: 'user-a' });
    await expect(upsertLocalAttendance({ ...base, userId: 'user-b' }))
      .rejects.toThrow(/another user/i);
  });

  it('rejects cross-school ownership attempts to delete attendance', async () => {
    const original = await addAttendanceRecord({ ...base, clientRecordId: 'school-owned' });
    await expect(deleteAttendanceRecord(
      original.clientRecordId,
      original.userId,
      'school-2'
    )).rejects.toThrow(/Unauthorized/i);

    const db = await initDB();
    expect(await db.get(ATTENDANCE_STORE, original.clientRecordId)).toEqual(original);
  });

  it('updates PENDING while preserving sync status and identity fields', async () => {
    const original = await addAttendanceRecord({
      ...base,
      clientRecordId: 'original',
      markedAt: 'old',
    });
    const updated = await upsertLocalAttendance({
      ...base,
      clientRecordId: 'replacement',
      status: 'ABSENT',
      markedAt: 'new',
    });
    expect(updated.clientRecordId).toBe('original');
    expect(updated.status).toBe('ABSENT');
    expect(updated.markedAt).toBe('new');
    expect(updated.syncStatus).toBe(SYNC_STATUSES.PENDING);
    expect(updated).toMatchObject({
      schoolId: original.schoolId,
      userId: original.userId,
      studentId: original.studentId,
      classId: original.classId,
      date: original.date,
    });
  });

  it('moves FAILED_RETRYABLE to PENDING after a successful update without changing identity', async () => {
    const original = {
      ...base,
      clientRecordId: 'retryable-original',
      syncStatus: SYNC_STATUSES.FAILED_RETRYABLE,
      markedAt: 'old',
    };
    await putRaw(original);

    const updated = await upsertLocalAttendance({
      ...base,
      clientRecordId: 'replacement',
      status: 'ABSENT',
      markedAt: 'new',
    });

    expect(updated).toEqual({
      ...original,
      status: 'ABSENT',
      markedAt: 'new',
      syncStatus: SYNC_STATUSES.PENDING,
    });
  });

  it('safely migrates existing records to database version 3', async () => {
    const db2 = await openDB(DB_NAME, 2, {
      upgrade(db, oldVersion, _newVersion, transaction) {
        const store = db.objectStoreNames.contains(ATTENDANCE_STORE)
          ? transaction.objectStore(ATTENDANCE_STORE)
          : db.createObjectStore(ATTENDANCE_STORE, { keyPath: 'clientRecordId' });
        if (!store.indexNames.contains('schoolStudentDate')) {
          store.createIndex('schoolStudentDate', ['schoolId', 'studentId', 'date'], { unique: false });
        }
      },
    });
    await db2.put(ATTENDANCE_STORE, {
      ...base,
      clientRecordId: 'existing',
      syncStatus: SYNC_STATUSES.PENDING,
      markedAt: 'old',
    });
    db2.close();
    resetDBCache();

    const db3 = await initDB(DB_VERSION);
    expect(db3.version).toBe(DB_VERSION);
    expect(db3.transaction(ATTENDANCE_STORE).store.index('schoolStudentDate').unique).toBe(true);
    expect(await db3.get(ATTENDANCE_STORE, 'existing')).toEqual({
      ...base,
      clientRecordId: 'existing',
      syncStatus: SYNC_STATUSES.PENDING,
      markedAt: 'old',
    });
  });

  it('aborts migration and preserves legacy duplicate records', async () => {
    const db2 = await openDB(DB_NAME, 2, {
      upgrade(db) {
        if (!db.objectStoreNames.contains(ATTENDANCE_STORE)) {
          db.createObjectStore(ATTENDANCE_STORE, { keyPath: 'clientRecordId' });
        }
      },
    });
    const legacyA = {
      ...base,
      clientRecordId: 'dup-a',
      syncStatus: SYNC_STATUSES.PENDING,
    };
    const legacyB = {
      ...base,
      clientRecordId: 'dup-b',
      syncStatus: SYNC_STATUSES.PENDING,
    };
    await db2.put(ATTENDANCE_STORE, legacyA);
    await db2.put(ATTENDANCE_STORE, legacyB);
    db2.close();
    resetDBCache();

    await expect(initDB(DB_VERSION)).rejects.toThrow(/Unsafe IndexedDB attendance migration|duplicate legacy/i);
    const surviving = await openDB(DB_NAME, 2);
    expect(await surviving.count(ATTENDANCE_STORE)).toBe(2);
    expect(await surviving.getAll(ATTENDANCE_STORE)).toEqual([legacyA, legacyB]);
    surviving.close();
  });

  it('exposes duplicate-key inspection for migration verification', () => {
    expect(findDuplicateAttendanceKeys([
      { ...base, clientRecordId: 'a' },
      { ...base, clientRecordId: 'b' },
    ])).toHaveLength(1);
  });
});
