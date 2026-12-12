import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { deleteDB } from 'idb';
const { getAttendanceForUserAndSchoolMock } = vi.hoisted(() => ({
  getAttendanceForUserAndSchoolMock: vi.fn(),
}));
vi.mock('../db/indexedDb.js', async (importOriginal) => {
  const actual = await importOriginal();
  getAttendanceForUserAndSchoolMock.mockImplementation(actual.getAttendanceForUserAndSchool);
  return {
    ...actual,
    getAttendanceForUserAndSchool: getAttendanceForUserAndSchoolMock,
  };
});
import {
  getAttendanceSummary,
  isValidCalendarDate,
  saveAttendanceBatch,
  saveOfflineAttendance,
} from './attendanceStorage';
import {
  DB_NAME,
  SYNC_STATUSES,
  getAttendanceForUserAndSchool,
  resetDBCache,
  updateAttendanceRecord,
  upsertLocalAttendance,
} from '../db/indexedDb';

describe('attendanceStorage', () => {
  beforeEach(() => {
    getAttendanceForUserAndSchoolMock.mockClear();
  });

  it('summarizes all stored sync statuses and latest markedAt without using syncedAt', async () => {
    const records = [
      { syncStatus: 'PENDING', markedAt: '2026-12-10T08:00:00.000Z' },
      { syncStatus: 'SYNCING', markedAt: '2026-12-10T09:00:00.000Z' },
      { syncStatus: 'SYNCED', markedAt: '2026-12-10T10:00:00.000Z', syncedAt: '2099-01-01T00:00:00.000Z' },
      { syncStatus: 'FAILED_RETRYABLE', markedAt: '2026-12-10T11:00:00.000Z' },
      { syncStatus: 'FAILED_PERMANENT', markedAt: '2026-12-10T12:00:00.000Z' },
    ];
    getAttendanceForUserAndSchoolMock.mockResolvedValueOnce(records);

    const summary = await getAttendanceSummary({ id: 'user-summary', schoolId: 'school-summary' });

    expect(getAttendanceForUserAndSchoolMock).toHaveBeenLastCalledWith('user-summary', 'school-summary');
    expect(summary).toEqual({
      total: 5,
      pendingCount: 1,
      syncingCount: 1,
      syncedCount: 1,
      failedRetryableCount: 1,
      failedPermanentCount: 1,
      lastSavedAt: '2026-12-10T12:00:00.000Z',
    });
    expect(records).toHaveLength(5);
  });

  it('returns zero counts and null lastSavedAt for an empty record list', async () => {
    getAttendanceForUserAndSchoolMock.mockResolvedValueOnce([]);

    await expect(getAttendanceSummary({ id: 'user-empty', schoolId: 'school-empty' }))
      .resolves.toEqual({
        total: 0,
        pendingCount: 0,
        syncingCount: 0,
        syncedCount: 0,
        failedRetryableCount: 0,
        failedPermanentCount: 0,
        lastSavedAt: null,
      });
  });

  it('uses authenticated user and school identifiers to isolate the source query', async () => {
    getAttendanceForUserAndSchoolMock
      .mockResolvedValueOnce([{ syncStatus: 'PENDING', markedAt: '2026-12-10T08:00:00.000Z' }])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ syncStatus: 'SYNCED', markedAt: '2026-12-10T09:00:00.000Z' }]);

    const userSummary = await getAttendanceSummary({ id: 'user-a', schoolId: 'school-a' });
    const otherUserSummary = await getAttendanceSummary({ id: 'user-b', schoolId: 'school-a' });
    const otherSchoolSummary = await getAttendanceSummary({ id: 'user-a', schoolId: 'school-b' });

    expect(getAttendanceForUserAndSchoolMock).toHaveBeenNthCalledWith(1, 'user-a', 'school-a');
    expect(getAttendanceForUserAndSchoolMock).toHaveBeenNthCalledWith(2, 'user-b', 'school-a');
    expect(getAttendanceForUserAndSchoolMock).toHaveBeenNthCalledWith(3, 'user-a', 'school-b');
    expect(userSummary.pendingCount).toBe(1);
    expect(userSummary.syncedCount).toBe(0);
    expect(otherUserSummary.total).toBe(0);
    expect(otherSchoolSummary.pendingCount).toBe(0);
    expect(otherSchoolSummary.syncedCount).toBe(1);
  });

  it('filters scoped records by classId and date', async () => {
    getAttendanceForUserAndSchoolMock.mockResolvedValueOnce([
      { classId: 'class-a', date: '2026-12-10', syncStatus: 'PENDING', markedAt: '2026-12-10T08:00:00Z' },
      { classId: 'class-a', date: '2026-12-11', syncStatus: 'SYNCED', markedAt: '2026-12-11T08:00:00Z' },
      { classId: 'class-b', date: '2026-12-10', syncStatus: 'FAILED_RETRYABLE', markedAt: '2026-12-10T09:00:00Z' },
    ]);

    const summary = await getAttendanceSummary(
      { id: 'user-filter', schoolId: 'school-filter' },
      { classId: 'class-a', date: '2026-12-10' }
    );

    expect(getAttendanceForUserAndSchoolMock).toHaveBeenLastCalledWith('user-filter', 'school-filter');
    expect(summary).toEqual({
      total: 1,
      pendingCount: 1,
      syncingCount: 0,
      syncedCount: 0,
      failedRetryableCount: 0,
      failedPermanentCount: 0,
      lastSavedAt: '2026-12-10T08:00:00Z',
    });
  });

  it('uses latest valid markedAt and ignores invalid, missing, and syncedAt timestamps', async () => {
    getAttendanceForUserAndSchoolMock.mockResolvedValueOnce([
      { syncStatus: 'PENDING', markedAt: '2026-12-10T08:00:00.000Z' },
      { syncStatus: 'PENDING', markedAt: 'invalid date', syncedAt: '2099-01-01T00:00:00.000Z' },
      { syncStatus: 'PENDING', markedAt: '2026-12-10T10:00:00.000Z' },
      { syncStatus: 'PENDING', syncedAt: '2100-01-01T00:00:00.000Z' },
    ]);

    const summary = await getAttendanceSummary({ id: 'user-time', schoolId: 'school-time' });
    expect(summary.lastSavedAt).toBe('2026-12-10T10:00:00.000Z');

    getAttendanceForUserAndSchoolMock.mockResolvedValueOnce([
      { syncStatus: 'PENDING', markedAt: 'not-a-date' },
      { syncStatus: 'PENDING' },
    ]);
    const noValidTimestamp = await getAttendanceSummary({ id: 'user-no-time', schoolId: 'school-no-time' });
    expect(noValidTimestamp.lastSavedAt).toBeNull();
  });

  it.each([
    null,
    { id: 'user-1' },
    { schoolId: 'school-1' },
  ])('rejects missing authenticated identifiers without querying IndexedDB', async (user) => {
    await expect(getAttendanceSummary(user)).rejects.toThrow(/Authenticated user and school context/);
    expect(getAttendanceForUserAndSchoolMock).not.toHaveBeenCalled();
  });

  it('propagates IndexedDB query failures', async () => {
    const failure = new Error('IndexedDB unavailable');
    getAttendanceForUserAndSchoolMock.mockRejectedValueOnce(failure);

    await expect(getAttendanceSummary({ id: 'user-error', schoolId: 'school-error' }))
      .rejects.toBe(failure);
  });

  it('validates strict calendar dates', () => {
    expect(isValidCalendarDate('2026-12-10')).toBe(true);
    expect(isValidCalendarDate('2026-02-30')).toBe(false);
    expect(isValidCalendarDate('2026-13-01')).toBe(false);
    expect(isValidCalendarDate('2026-1-01')).toBe(false);
    expect(isValidCalendarDate('')).toBe(false);
  });

  it('reports partial batch success and failed student', async () => {
    const saveOne = vi.fn(async ({ studentId }) => {
      if (studentId === 'student-2') throw new Error('IndexedDB write failed');
      return { studentId };
    });

    const result = await saveAttendanceBatch({
      user: { id: 'user-1', schoolId: 'school-1' },
      classId: 'class-1',
      date: '2026-12-10',
      entries: [
        { id: 'student-1', name: 'Asha', status: 'PRESENT' },
        { id: 'student-2', name: 'Bala', status: 'ABSENT' },
      ],
      saveOne,
    });

    expect(result.savedCount).toBe(1);
    expect(result.failedCount).toBe(1);
    expect(result.totalCount).toBe(2);
    expect(result.failures).toEqual([
      {
        studentId: 'student-2',
        studentName: 'Bala',
        error: 'IndexedDB write failed',
      },
    ]);
  });

  it('allows safe retry because duplicate save is an idempotent upsert', async () => {
    const saveOne = vi.fn()
      .mockRejectedValueOnce(new Error('temporary'))
      .mockResolvedValueOnce({ clientRecordId: 'same' });

    const entries = [{ id: 'student-1', name: 'Asha', status: 'PRESENT' }];
    const first = await saveAttendanceBatch({
      user: { id: 'user-1', schoolId: 'school-1' },
      classId: 'class-1',
      date: '2026-12-10',
      entries,
      saveOne,
    });
    const retry = await saveAttendanceBatch({
      user: { id: 'user-1', schoolId: 'school-1' },
      classId: 'class-1',
      date: '2026-12-10',
      entries,
      saveOne,
    });

    expect(first.savedCount).toBe(0);
    expect(first.failures).toHaveLength(1);
    expect(retry.savedCount).toBe(1);
  });

  it('rejects invalid entries and every occurrence of duplicate student ids', async () => {
    const saveOne = vi.fn(async () => ({ saved: true }));
    const result = await saveAttendanceBatch({
      user: { id: 'user-1', schoolId: 'school-1' },
      classId: 'class-1',
      date: '2026-12-10',
      entries: [
        { id: 'student-good', name: 'Good', status: 'PRESENT' },
        { id: 'student-bad-status', name: 'Bad status', status: 'LATE' },
        null,
        { id: ' duplicate ', name: 'Duplicate one', status: 'PRESENT' },
        { id: 'duplicate', name: 'Duplicate two', status: 'ABSENT' },
      ],
      saveOne,
    });

    expect(saveOne).toHaveBeenCalledTimes(1);
    expect(saveOne).toHaveBeenCalledWith({
      user: { id: 'user-1', schoolId: 'school-1' },
      classId: 'class-1',
      studentId: 'student-good',
      date: '2026-12-10',
      status: 'PRESENT',
    });
    expect(result).toMatchObject({
      totalCount: 5,
      savedCount: 1,
      failedCount: 4,
    });
    expect(result.failures.map((failure) => failure.studentName)).toEqual([
      'Bad status',
      'Entry 3',
      'Duplicate one',
      'Duplicate two',
    ]);
  });

  it('rejects non-array batch input instead of silently treating it as empty', async () => {
    await expect(saveAttendanceBatch({ entries: {} }))
      .rejects.toThrow(/entries must be an array/i);
  });

  it('preserves committed IndexedDB records when a later entry fails and retries the failed entry', async () => {
    resetDBCache();
    await deleteDB(DB_NAME).catch(() => {});
    const user = { id: 'user-integration', schoolId: 'school-integration' };
    const entries = [
      { id: 'student-committed', name: 'Asha', status: 'PRESENT' },
      { id: 'student-retry', name: 'Bala', status: 'ABSENT' },
    ];
    const firstAttempt = await saveAttendanceBatch({
      user,
      classId: 'class-integration',
      date: '2026-12-10',
      entries,
      saveOne: vi.fn(async (args) => {
        if (args.studentId === 'student-retry') throw new Error('Temporary IndexedDB failure');
        return saveOfflineAttendance(args);
      }),
    });

    expect(firstAttempt).toMatchObject({ savedCount: 1, failedCount: 1 });
    const afterFirstAttempt = await getAttendanceForUserAndSchool(user.id, user.schoolId);
    expect(afterFirstAttempt).toHaveLength(1);
    expect(afterFirstAttempt[0].studentId).toBe('student-committed');
    const committedId = afterFirstAttempt[0].clientRecordId;

    const retry = await saveAttendanceBatch({
      user,
      classId: 'class-integration',
      date: '2026-12-10',
      entries,
    });
    expect(retry).toMatchObject({ savedCount: 2, failedCount: 0 });
    const afterRetry = await getAttendanceForUserAndSchool(user.id, user.schoolId);
    expect(afterRetry).toHaveLength(2);
    expect(afterRetry.find((record) => record.studentId === 'student-committed').clientRecordId).toBe(committedId);

    resetDBCache();
    await deleteDB(DB_NAME);
  });

  it('reports transaction failures as failed saves and preserves the existing record', async () => {
    resetDBCache();
    await deleteDB(DB_NAME).catch(() => {});
    const user = { id: 'user-transaction', schoolId: 'school-transaction' };
    const original = await saveOfflineAttendance({
      user,
      classId: 'class-transaction',
      studentId: 'student-transaction',
      date: '2026-12-10',
      status: 'PRESENT',
    });
    await updateAttendanceRecord(original.clientRecordId, {
      syncStatus: SYNC_STATUSES.FAILED_RETRYABLE,
    });

    const result = await saveAttendanceBatch({
      user,
      classId: 'class-transaction',
      date: '2026-12-10',
      entries: [{ id: 'student-transaction', name: 'Asha', status: 'ABSENT' }],
      saveOne: ({ user: saveUser, classId, studentId, date, status }) =>
        upsertLocalAttendance({
          userId: saveUser.id,
          schoolId: saveUser.schoolId,
          classId,
          studentId,
          date,
          status,
          markedAt: Symbol('uncloneable'),
        }),
    });

    expect(result).toMatchObject({ savedCount: 0, failedCount: 1 });
    const records = await getAttendanceForUserAndSchool(user.id, user.schoolId);
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({
      clientRecordId: original.clientRecordId,
      schoolId: original.schoolId,
      userId: original.userId,
      studentId: original.studentId,
      classId: original.classId,
      date: original.date,
      status: 'PRESENT',
      markedAt: original.markedAt,
      syncStatus: SYNC_STATUSES.FAILED_RETRYABLE,
    });

    resetDBCache();
    await deleteDB(DB_NAME);
  });
});
