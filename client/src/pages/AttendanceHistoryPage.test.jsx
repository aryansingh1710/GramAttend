import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({
  correctAttendanceRecord: vi.fn(),
  getAttendanceHistory: vi.fn(),
  getAttendanceRoster: vi.fn(),
  getAttendanceForUserAndSchool: vi.fn(),
  applyServerAttendanceCorrection: vi.fn(),
  useAuth: vi.fn(),
}));

vi.mock('../api/attendanceApi', () => ({
  correctAttendanceRecord: api.correctAttendanceRecord,
  getAttendanceHistory: api.getAttendanceHistory,
}));
vi.mock('../api/rosterApi', () => ({ getAttendanceRoster: api.getAttendanceRoster }));
vi.mock('../context/AuthContext', () => ({ useAuth: api.useAuth }));
vi.mock('../db/indexedDb', () => ({
  SYNC_STATUSES: {
    PENDING: 'PENDING',
    SYNCING: 'SYNCING',
    SYNCED: 'SYNCED',
    FAILED_RETRYABLE: 'FAILED_RETRYABLE',
    FAILED_PERMANENT: 'FAILED_PERMANENT',
  },
  applyServerAttendanceCorrection: api.applyServerAttendanceCorrection,
  getAttendanceForUserAndSchool: api.getAttendanceForUserAndSchool,
}));

import { AttendanceHistoryPage } from './AttendanceHistoryPage';

const serverRecord = {
  id: 'attendance-1',
  clientRecordId: 'client-1',
  studentId: 'student-1',
  studentName: 'Asha',
  rollNumber: '1',
  classId: 'class-1',
  className: 'Grade 5',
  section: 'A',
  date: '2026-12-12',
  status: 'PRESENT',
  markedAt: '2026-12-12T08:30:00.000Z',
  syncStatus: 'SYNCED',
  corrections: [],
};

afterEach(cleanup);

beforeEach(() => {
  vi.clearAllMocks();
  api.useAuth.mockReturnValue({ user: { id: 'admin-1', name: 'School Admin', schoolId: 'school-1', role: 'ADMIN' } });
  api.getAttendanceForUserAndSchool.mockResolvedValue([]);
  api.getAttendanceRoster.mockResolvedValue({
    classes: [{ id: 'class-1', name: 'Grade 5', section: 'A' }],
    students: [{ id: 'student-1', name: 'Asha', rollNumber: '1', classId: 'class-1' }],
  });
  api.getAttendanceHistory.mockResolvedValue({ records: [serverRecord], truncated: false });
});

describe('AttendanceHistoryPage', () => {
  it('shows server-confirmed attendance and requests filters from the server', async () => {
    render(<AttendanceHistoryPage />);

    expect(await screen.findByText('Asha')).toBeInTheDocument();
    expect(screen.getByText('Synced')).toBeInTheDocument();
    expect(api.getAttendanceHistory).toHaveBeenCalledWith({});

    fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-12-12' } });
    await waitFor(() => {
      expect(api.getAttendanceHistory).toHaveBeenLastCalledWith({ date: '2026-12-12' });
    });
  });

  it('lets an admin correct a server record with a required reason and shows the audit log', async () => {
    api.correctAttendanceRecord.mockResolvedValue({
      id: 'attendance-1',
      clientRecordId: 'client-1',
      status: 'ABSENT',
      correction: {
        previousStatus: 'PRESENT',
        newStatus: 'ABSENT',
        reason: 'Verified against the register.',
        correctedAt: '2026-12-12T10:00:00.000Z',
      },
    });
    render(<AttendanceHistoryPage />);

    await screen.findByText('Asha');
    fireEvent.click(screen.getByRole('button', { name: 'Correct' }));
    fireEvent.change(screen.getByLabelText('Correct status'), { target: { value: 'ABSENT' } });
    fireEvent.change(screen.getByLabelText('Reason (required)'), { target: { value: 'Verified against the register.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save correction' }));

    await waitFor(() => expect(api.correctAttendanceRecord).toHaveBeenCalledWith('attendance-1', {
      status: 'ABSENT',
      reason: 'Verified against the register.',
    }));
    expect(await screen.findByRole('status')).toHaveTextContent('Attendance corrected.');
    fireEvent.click(screen.getByText('1 correction'));
    expect(screen.getByText('PRESENT to ABSENT')).toBeInTheDocument();
    expect(screen.getByText('Reason: Verified against the register.')).toBeInTheDocument();
  });

  it('does not offer corrections to teachers', async () => {
    api.useAuth.mockReturnValue({ user: { id: 'teacher-1', schoolId: 'school-1', role: 'TEACHER' } });
    render(<AttendanceHistoryPage />);

    expect(await screen.findByText('Asha')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Correct' })).not.toBeInTheDocument();
  });
});
