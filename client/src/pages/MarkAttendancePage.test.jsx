import '@testing-library/jest-dom/vitest';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { getLocalAttendanceMock, saveAttendanceBatchMock } = vi.hoisted(() => ({
  getLocalAttendanceMock: vi.fn(),
  saveAttendanceBatchMock: vi.fn(),
}));

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 'user-1', schoolId: 'school-1' },
  }),
}));

vi.mock('../services/attendanceStorage', () => ({
  getKolkataDateString: () => '2026-12-10',
  getLocalAttendanceForClassDate: getLocalAttendanceMock,
  saveAttendanceBatch: saveAttendanceBatchMock,
}));

vi.mock('../api/rosterApi', () => ({
  getAttendanceRoster: vi.fn(async () => {
    throw new Error(
      'Roster integration unavailable: the backend has no classes/students roster endpoints and no roster context service is implemented.'
    );
  }),
}));

import { MarkAttendancePage } from './MarkAttendancePage';

afterEach(cleanup);
beforeEach(() => {
  getLocalAttendanceMock.mockReset().mockResolvedValue([]);
  saveAttendanceBatchMock.mockReset().mockResolvedValue({
    totalCount: 1,
    savedCount: 1,
    failedCount: 0,
    failures: [],
  });
});

describe('MarkAttendancePage roster integration', () => {
  it('renders supplied real roster props and students for a class', () => {
    render(
      <MarkAttendancePage
        classes={[{ id: 'class-1', name: 'Grade 5', section: 'A' }]}
        students={[
          { id: 'student-1', name: 'Asha', rollNumber: '1', classId: 'class-1' },
        ]}
      />
    );

    expect(screen.getByRole('heading', { name: 'Mark Attendance' })).toBeInTheDocument();
    expect(screen.getByText('Asha')).toBeInTheDocument();
  });

  it('shows the exact missing roster dependency when App has no props', async () => {
    render(<MarkAttendancePage />);

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(
        'Roster integration unavailable'
      );
    });
  });

  it('clears statuses on selection changes and ignores stale attendance reads', async () => {
    const pendingReads = [];
    getLocalAttendanceMock.mockImplementation(
      () => new Promise((resolve) => pendingReads.push(resolve))
    );

    render(
      <MarkAttendancePage
        classes={[
          { id: 'class-1', name: 'Grade 5', section: 'A' },
          { id: 'class-2', name: 'Grade 6', section: 'A' },
        ]}
        students={[
          { id: 'student-1', name: 'Asha', rollNumber: '1', classId: 'class-1' },
          { id: 'student-2', name: 'Bala', rollNumber: '2', classId: 'class-2' },
        ]}
      />
    );

    await waitFor(() => expect(pendingReads).toHaveLength(1));
    fireEvent.change(screen.getByLabelText('Class'), {
      target: { value: 'class-2' },
    });
    await waitFor(() => expect(pendingReads).toHaveLength(2));

    await act(async () => {
      pendingReads[1]([{ studentId: 'student-2', status: 'ABSENT' }]);
    });
    const absentButton = screen.getByRole('button', { name: 'Absent' });
    await waitFor(() => expect(absentButton).toHaveClass('bg-error'));

    await act(async () => {
      pendingReads[0]([{ studentId: 'student-1', status: 'PRESENT' }]);
    });
    expect(screen.getByRole('button', { name: 'Absent' })).toHaveClass('bg-error');
    expect(screen.getByRole('button', { name: 'Present' })).not.toHaveClass('bg-primary');

    fireEvent.change(screen.getByLabelText('Date (IST)'), {
      target: { value: '2026-12-11' },
    });
    await waitFor(() => expect(pendingReads).toHaveLength(3));
    expect(screen.getByRole('button', { name: 'Absent' })).not.toHaveClass('bg-error');
    expect(screen.getByRole('button', { name: 'Save Attendance' })).toBeDisabled();
  });

  it('shows local attendance read errors and allows retry', async () => {
    getLocalAttendanceMock
      .mockRejectedValueOnce(new Error('IndexedDB is unavailable'))
      .mockResolvedValueOnce([]);

    render(
      <MarkAttendancePage
        classes={[{ id: 'class-1', name: 'Grade 5', section: 'A' }]}
        students={[
          { id: 'student-1', name: 'Asha', rollNumber: '1', classId: 'class-1' },
        ]}
      />
    );

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'IndexedDB is unavailable'
    );
    expect(screen.getByRole('button', { name: 'Save Attendance' })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: 'Retry loading saved attendance' }));
    await waitFor(() => {
      expect(getLocalAttendanceMock).toHaveBeenCalledTimes(2);
      expect(screen.queryByText('IndexedDB is unavailable')).not.toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: 'Present' })).toBeEnabled();
  });

  it('locks selection and attendance controls while saving', async () => {
    let finishSave;
    saveAttendanceBatchMock.mockReturnValueOnce(
      new Promise((resolve) => {
        finishSave = resolve;
      })
    );

    render(
      <MarkAttendancePage
        classes={[{ id: 'class-1', name: 'Grade 5', section: 'A' }]}
        students={[
          { id: 'student-1', name: 'Asha', rollNumber: '1', classId: 'class-1' },
        ]}
      />
    );

    await screen.findAllByRole('button', { name: 'Present' });
    fireEvent.click(screen.getByRole('button', { name: 'Present' }));
    act(() => {
      const saveButton = screen.getByRole('button', { name: 'Save Attendance' });
      fireEvent.click(saveButton);
      fireEvent.click(saveButton);
    });

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Saving...' })).toBeDisabled();
    });
    expect(screen.getByLabelText('Class')).toBeDisabled();
    expect(screen.getByLabelText('Date (IST)')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Present' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Absent' })).toBeDisabled();
    expect(saveAttendanceBatchMock).toHaveBeenCalledTimes(1);

    await act(async () => {
      finishSave({
        totalCount: 1,
        savedCount: 1,
        failedCount: 0,
        failures: [],
      });
    });
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Save Attendance' })).toBeEnabled();
    });
  });

  it('shows partial save counts and retains failed statuses for retry', async () => {
    saveAttendanceBatchMock
      .mockResolvedValueOnce({
        totalCount: 2,
        savedCount: 1,
        failedCount: 1,
        failures: [{ studentId: 'student-2', studentName: 'Bala', error: 'Temporary write error' }],
      })
      .mockResolvedValueOnce({ totalCount: 2, savedCount: 2, failedCount: 0, failures: [] });
    render(
      <MarkAttendancePage
        classes={[{ id: 'class-1', name: 'Grade 5', section: 'A' }]}
        students={[
          { id: 'student-1', name: 'Asha', rollNumber: '1', classId: 'class-1' },
          { id: 'student-2', name: 'Bala', rollNumber: '2', classId: 'class-1' },
        ]}
      />
    );
    await screen.findAllByRole('button', { name: 'Present' });
    fireEvent.click(screen.getAllByRole('button', { name: 'Present' })[0]);
    fireEvent.click(screen.getAllByRole('button', { name: 'Absent' })[1]);
    fireEvent.click(screen.getByRole('button', { name: 'Save Attendance' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Saved 1 of 2 attendance records locally; 1 failed');
    expect(screen.getAllByRole('button', { name: 'Absent' })[1]).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: 'Save Attendance' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Saved all 2 attendance record(s) locally');
    expect(saveAttendanceBatchMock).toHaveBeenCalledTimes(2);
  });

  it('shows all-failed counts without a success message', async () => {
    saveAttendanceBatchMock.mockResolvedValueOnce({
      totalCount: 1,
      savedCount: 0,
      failedCount: 1,
      failures: [{ studentId: 'student-1', studentName: 'Asha', error: 'Disk full' }],
    });
    render(
      <MarkAttendancePage
        classes={[{ id: 'class-1', name: 'Grade 5', section: 'A' }]}
        students={[{ id: 'student-1', name: 'Asha', rollNumber: '1', classId: 'class-1' }]}
      />
    );
    await screen.findByRole('button', { name: 'Present' });
    fireEvent.click(screen.getByRole('button', { name: 'Present' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save Attendance' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Saved 0 of 1 attendance records; all 1 failed');
    expect(screen.queryByText(/Saved all/)).not.toBeInTheDocument();
  });

  it('shows a friendly error and resets saving after a batch rejection', async () => {
    saveAttendanceBatchMock.mockRejectedValueOnce(new Error('IndexedDB unavailable'));
    render(
      <MarkAttendancePage
        classes={[{ id: 'class-1', name: 'Grade 5', section: 'A' }]}
        students={[{ id: 'student-1', name: 'Asha', rollNumber: '1', classId: 'class-1' }]}
      />
    );
    await screen.findByRole('button', { name: 'Present' });
    fireEvent.click(screen.getByRole('button', { name: 'Present' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save Attendance' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Unable to save attendance locally. Please try again.');
    expect(screen.getByRole('button', { name: 'Save Attendance' })).toBeEnabled();
    expect(screen.queryByText(/Saved all/)).not.toBeInTheDocument();
  });

  it('rejects malformed batch results and resets saving without success feedback', async () => {
    saveAttendanceBatchMock.mockResolvedValueOnce({
      totalCount: 1,
      savedCount: 1,
      failedCount: 0,
      failures: [{ studentId: 'unexpected' }],
    });
    render(
      <MarkAttendancePage
        classes={[{ id: 'class-1', name: 'Grade 5', section: 'A' }]}
        students={[{ id: 'student-1', name: 'Asha', rollNumber: '1', classId: 'class-1' }]}
      />
    );
    await screen.findByRole('button', { name: 'Present' });
    fireEvent.click(screen.getByRole('button', { name: 'Present' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save Attendance' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Unable to save attendance locally. Please try again.');
    expect(screen.getByRole('button', { name: 'Save Attendance' })).toBeEnabled();
    expect(screen.queryByText(/Saved all/)).not.toBeInTheDocument();
  });
});
