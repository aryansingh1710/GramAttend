import { beforeEach, describe, expect, it, vi } from 'vitest';

const { getMock, postMock, patchMock } = vi.hoisted(() => ({ getMock: vi.fn(), postMock: vi.fn(), patchMock: vi.fn() }));
vi.mock('./axios', () => ({ default: { get: getMock, post: postMock, patch: patchMock } }));

import { correctAttendanceRecord, getAttendanceHistory, getAttendanceReport, syncAttendanceRecords } from './attendanceApi';

describe('attendanceApi', () => {
  beforeEach(() => vi.clearAllMocks());

  it('posts records and accepts a complete per-record acknowledgement', async () => {
    const records = [{ clientRecordId: 'record-1', status: 'PRESENT' }];
    const results = [{ clientRecordId: 'record-1', outcome: 'synced' }];
    postMock.mockResolvedValue({ data: { results } });

    await expect(syncAttendanceRecords(records)).resolves.toEqual(results);
    expect(postMock).toHaveBeenCalledWith('/attendance/sync', { records });
  });

  it.each([
    [],
    [{ clientRecordId: 'other-id', outcome: 'synced' }],
    [{ clientRecordId: 'record-1', outcome: 'failed' }],
    [{ clientRecordId: 'record-1', outcome: 'unknown' }],
  ])('rejects incomplete or malformed sync acknowledgements', async (results) => {
    postMock.mockResolvedValue({ data: { results } });
    await expect(syncAttendanceRecords([{ clientRecordId: 'record-1' }])).rejects.toThrow(/invalid attendance sync response|invalid attendance sync result|did not account/i);
  });

  it('requests a scoped server report and validates the aggregate response', async () => {
    const report = { present: 2, absent: 1, total: 3, students: [] };
    getMock.mockResolvedValue({ data: { report } });

    await expect(getAttendanceReport({ month: '2026-12', classId: 'class-1' })).resolves.toEqual(report);
    expect(getMock).toHaveBeenCalledWith('/attendance/reports', {
      params: { month: '2026-12', classId: 'class-1' },
    });
  });

  it('rejects internally inconsistent report totals', async () => {
    getMock.mockResolvedValue({ data: { report: { present: 2, absent: 1, total: 4, students: [] } } });
    await expect(getAttendanceReport({ date: '2026-12-12' })).rejects.toThrow(/invalid attendance report/i);
  });

  it('requests history with filters and validates server-confirmed records', async () => {
    const records = [{
      id: 'attendance-1',
      clientRecordId: 'client-1',
      studentId: 'student-1',
      classId: 'class-1',
      date: '2026-12-12',
      status: 'PRESENT',
      syncStatus: 'SYNCED',
    }];
    getMock.mockResolvedValue({ data: { records, truncated: true } });

    await expect(getAttendanceHistory({ date: '2026-12-12', classId: 'class-1' })).resolves.toEqual({ records, truncated: true });
    expect(getMock).toHaveBeenCalledWith('/attendance/history', {
      params: { date: '2026-12-12', classId: 'class-1' },
    });
  });

  it('sends a reasoned attendance correction', async () => {
    const attendance = { id: 'attendance-1', clientRecordId: 'client-1', status: 'ABSENT' };
    patchMock.mockResolvedValue({ data: { attendance } });

    await expect(correctAttendanceRecord('attendance-1', { status: 'ABSENT', reason: '  Teacher confirmed  ' })).resolves.toEqual(attendance);
    expect(patchMock).toHaveBeenCalledWith('/attendance/attendance-1', {
      status: 'ABSENT',
      reason: 'Teacher confirmed',
    });
  });
});
