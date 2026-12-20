import { beforeEach, describe, expect, it, vi } from 'vitest';

const { getAttendanceForUserAndSchoolMock, setAttendanceSyncStatusMock, syncAttendanceRecordsMock } = vi.hoisted(() => ({
  getAttendanceForUserAndSchoolMock: vi.fn(),
  setAttendanceSyncStatusMock: vi.fn(),
  syncAttendanceRecordsMock: vi.fn(),
}));

vi.mock('../db/indexedDb', () => ({
  SYNC_STATUSES: {
    PENDING: 'PENDING',
    SYNCING: 'SYNCING',
    SYNCED: 'SYNCED',
    FAILED_RETRYABLE: 'FAILED_RETRYABLE',
    FAILED_PERMANENT: 'FAILED_PERMANENT',
  },
  getAttendanceForUserAndSchool: getAttendanceForUserAndSchoolMock,
  setAttendanceSyncStatus: setAttendanceSyncStatusMock,
}));
vi.mock('../api/attendanceApi', () => ({ syncAttendanceRecords: syncAttendanceRecordsMock }));

import { syncAttendanceNow } from './attendanceSync';

const user = { id: 'user-1', schoolId: 'school-1', role: 'TEACHER' };
const record = {
  clientRecordId: 'record-1',
  userId: user.id,
  schoolId: user.schoolId,
  studentId: 'student-1',
  classId: 'class-1',
  date: '2026-12-12',
  status: 'PRESENT',
  markedAt: '2026-12-12T08:30:00.000Z',
  syncStatus: 'PENDING',
};

describe('attendanceSync', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setAttendanceSyncStatusMock.mockResolvedValue({});
  });

  it('claims pending records and marks them synced only after server acknowledgement', async () => {
    getAttendanceForUserAndSchoolMock.mockResolvedValue([record]);
    syncAttendanceRecordsMock.mockResolvedValue([{ clientRecordId: record.clientRecordId, outcome: 'synced' }]);

    await expect(syncAttendanceNow(user)).resolves.toEqual({ total: 1, synced: 1, retryable: 0, permanent: 0 });
    expect(setAttendanceSyncStatusMock).toHaveBeenNthCalledWith(1, expect.objectContaining({
      clientRecordId: record.clientRecordId,
      userId: user.id,
      schoolId: user.schoolId,
      syncStatus: 'SYNCING',
    }));
    expect(syncAttendanceRecordsMock).toHaveBeenCalledWith([{
      clientRecordId: record.clientRecordId,
      studentId: record.studentId,
      classId: record.classId,
      date: record.date,
      status: record.status,
      markedAt: record.markedAt,
    }]);
    expect(setAttendanceSyncStatusMock).toHaveBeenLastCalledWith(expect.objectContaining({
      clientRecordId: record.clientRecordId,
      syncStatus: 'SYNCED',
    }));
  });

  it('recovers an interrupted syncing record and retries it', async () => {
    getAttendanceForUserAndSchoolMock.mockResolvedValue([{ ...record, syncStatus: 'SYNCING' }]);
    syncAttendanceRecordsMock.mockResolvedValue([{ clientRecordId: record.clientRecordId, outcome: 'synced' }]);

    await expect(syncAttendanceNow(user)).resolves.toMatchObject({ synced: 1 });
    expect(setAttendanceSyncStatusMock).toHaveBeenNthCalledWith(1, expect.objectContaining({
      syncStatus: 'FAILED_RETRYABLE',
      errorMessage: expect.stringMatching(/interrupted/i),
    }));
    expect(setAttendanceSyncStatusMock).toHaveBeenNthCalledWith(2, expect.objectContaining({ syncStatus: 'SYNCING' }));
  });

  it('keeps transient server failures retryable and preserves permanent failures', async () => {
    const second = { ...record, clientRecordId: 'record-2', syncStatus: 'FAILED_RETRYABLE' };
    getAttendanceForUserAndSchoolMock.mockResolvedValue([record, second]);
    syncAttendanceRecordsMock.mockResolvedValue([
      { clientRecordId: record.clientRecordId, outcome: 'failed', permanent: false, message: 'Try later.' },
      { clientRecordId: second.clientRecordId, outcome: 'failed', permanent: true, message: 'Invalid class.' },
    ]);

    await expect(syncAttendanceNow(user)).resolves.toEqual({ total: 2, synced: 0, retryable: 1, permanent: 1 });
    expect(setAttendanceSyncStatusMock).toHaveBeenCalledWith(expect.objectContaining({
      clientRecordId: record.clientRecordId,
      syncStatus: 'FAILED_RETRYABLE',
      errorMessage: 'Try later.',
    }));
    expect(setAttendanceSyncStatusMock).toHaveBeenCalledWith(expect.objectContaining({
      clientRecordId: second.clientRecordId,
      syncStatus: 'FAILED_PERMANENT',
      errorMessage: 'Invalid class.',
    }));
  });

  it('returns sent records to retryable state when the request fails', async () => {
    getAttendanceForUserAndSchoolMock.mockResolvedValue([record]);
    syncAttendanceRecordsMock.mockRejectedValue(new Error('network unavailable'));

    await expect(syncAttendanceNow(user)).resolves.toEqual({ total: 1, synced: 0, retryable: 1, permanent: 0 });
    expect(setAttendanceSyncStatusMock).toHaveBeenLastCalledWith(expect.objectContaining({
      clientRecordId: record.clientRecordId,
      syncStatus: 'FAILED_RETRYABLE',
      errorMessage: 'network unavailable',
    }));
  });

  it('skips records that have already reached a permanent failure state', async () => {
    getAttendanceForUserAndSchoolMock.mockResolvedValue([{ ...record, syncStatus: 'FAILED_PERMANENT' }]);

    await expect(syncAttendanceNow(user)).resolves.toEqual({ total: 0, synced: 0, retryable: 0, permanent: 0 });
    expect(syncAttendanceRecordsMock).not.toHaveBeenCalled();
    expect(setAttendanceSyncStatusMock).not.toHaveBeenCalled();
  });

  it('does not read or change local attendance for a School Admin', async () => {
    await expect(syncAttendanceNow({ id: 'admin-1', schoolId: 'school-1', role: 'ADMIN' })).rejects.toThrow(/only an authenticated teacher/i);
    expect(getAttendanceForUserAndSchoolMock).not.toHaveBeenCalled();
    expect(setAttendanceSyncStatusMock).not.toHaveBeenCalled();
    expect(syncAttendanceRecordsMock).not.toHaveBeenCalled();
  });
});
