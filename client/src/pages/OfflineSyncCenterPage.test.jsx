import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({
  getAttendanceForUserAndSchool: vi.fn(),
  getAttendanceRoster: vi.fn(),
  syncAttendanceNow: vi.fn(),
  useAuth: vi.fn(),
}));

vi.mock('../context/AuthContext', () => ({ useAuth: api.useAuth }));
vi.mock('../db/indexedDb', () => ({
  SYNC_STATUSES: {
    PENDING: 'PENDING',
    SYNCING: 'SYNCING',
    SYNCED: 'SYNCED',
    FAILED_RETRYABLE: 'FAILED_RETRYABLE',
    FAILED_PERMANENT: 'FAILED_PERMANENT',
  },
  getAttendanceForUserAndSchool: api.getAttendanceForUserAndSchool,
}));
vi.mock('../api/rosterApi', () => ({ getAttendanceRoster: api.getAttendanceRoster }));
vi.mock('../services/attendanceSync', () => ({ syncAttendanceNow: api.syncAttendanceNow }));

import { OfflineSyncCenterPage } from './OfflineSyncCenterPage';

afterEach(cleanup);

beforeEach(() => {
  vi.clearAllMocks();
  api.useAuth.mockReturnValue({ user: { id: 'teacher-1', schoolId: 'school-1', role: 'TEACHER' } });
  api.getAttendanceForUserAndSchool.mockResolvedValue([
    { clientRecordId: 'pending-1', studentId: 'student-1', classId: 'class-1', date: '2026-12-12', status: 'PRESENT', syncStatus: 'PENDING' },
    { clientRecordId: 'failed-1', studentId: 'student-2', classId: 'class-1', date: '2026-12-12', status: 'ABSENT', syncStatus: 'FAILED_PERMANENT' },
  ]);
  api.getAttendanceRoster.mockResolvedValue({
    classes: [{ id: 'class-1', name: 'Grade 5', section: 'A' }],
    students: [],
  });
});

describe('OfflineSyncCenterPage', () => {
  it('warns users to keep unsynced attendance on this device', async () => {
    render(<OfflineSyncCenterPage />);

    expect(await screen.findByRole('alert')).toHaveTextContent('2 attendance records are stored only on this device');
    expect(screen.getByRole('alert')).toHaveTextContent('Do not clear browser data or uninstall this app');
  });
});
