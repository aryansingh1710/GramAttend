import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const { getRecordsMock, useAuthMock } = vi.hoisted(() => ({
  getRecordsMock: vi.fn(),
  useAuthMock: vi.fn(),
}));

vi.mock('../context/AuthContext', () => ({ useAuth: useAuthMock }));
vi.mock('../db/indexedDb', () => ({
  SYNC_STATUSES: {
    PENDING: 'PENDING',
    SYNCING: 'SYNCING',
    SYNCED: 'SYNCED',
    FAILED_RETRYABLE: 'FAILED_RETRYABLE',
    FAILED_PERMANENT: 'FAILED_PERMANENT',
  },
  getAttendanceForUserAndSchool: getRecordsMock,
}));

import { SettingsPage } from './SettingsPage';

const user = {
  id: 'user-1',
  schoolId: 'school-1',
  name: 'Asha Teacher',
  email: 'asha@example.com',
  phone: '+911234567890',
  role: 'TEACHER',
};

function renderSettings() {
  return render(<MemoryRouter><SettingsPage /></MemoryRouter>);
}

describe('SettingsPage', () => {
  afterEach(cleanup);

  beforeEach(() => {
    vi.clearAllMocks();
    useAuthMock.mockReturnValue({ user });
    getRecordsMock.mockResolvedValue([
      { syncStatus: 'SYNCED', syncedAt: '2026-12-12T08:30:00.000Z' },
      { syncStatus: 'PENDING' },
      { syncStatus: 'FAILED_PERMANENT' },
    ]);
  });

  it('shows the signed-in account and local attendance status', async () => {
    renderSettings();

    expect(await screen.findByText('Asha Teacher')).toBeInTheDocument();
    expect(screen.getByText('asha@example.com')).toBeInTheDocument();
    expect(screen.getByText('+911234567890')).toBeInTheDocument();
    expect(screen.getByText('School ID')).toBeInTheDocument();
    expect(screen.getByText('Local storage available')).toBeInTheDocument();
    expect(screen.getByText('Attendance records on this device').parentElement).toHaveTextContent('3');
    expect(screen.getByText('Waiting to sync or retry').parentElement).toHaveTextContent('1');
    expect(screen.getByText('Failed permanently').parentElement).toHaveTextContent('1');
    expect(screen.getByRole('alert')).toHaveTextContent('stored only on this device');
    expect(screen.getByRole('alert')).toHaveTextContent('Do not clear browser data');
    expect(screen.getByRole('link', { name: 'Open Sync Center' })).toHaveAttribute('href', '/sync');
  });

  it('does not warn about local data when every record is server-confirmed', async () => {
    getRecordsMock.mockResolvedValue([{ syncStatus: 'SYNCED' }]);
    renderSettings();

    expect(await screen.findByText('Attendance records on this device')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('shows a storage problem and gives a retry action', async () => {
    getRecordsMock.mockRejectedValueOnce(new Error('IndexedDB is blocked.'));
    renderSettings();

    expect(await screen.findByRole('alert')).toHaveTextContent('IndexedDB is blocked.');
    expect(screen.getByText('Storage unavailable')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Check again' })).toBeInTheDocument();
  });

  it('requires a valid authenticated account before reading local data', async () => {
    useAuthMock.mockReturnValue({ user: null });
    renderSettings();

    expect(await screen.findByRole('alert')).toHaveTextContent('Please sign in again.');
    expect(getRecordsMock).not.toHaveBeenCalled();
  });

  it('shows legacy Admin offline rows for review without exposing sync controls or mutating storage', async () => {
    const legacyAdmin = { ...user, role: 'ADMIN', name: 'School Admin' };
    const legacyRows = [
      { clientRecordId: 'legacy-1', date: '2026-12-10', studentId: 'student-1', classId: 'class-1', status: 'PRESENT', syncStatus: 'PENDING' },
    ];
    useAuthMock.mockReturnValue({ user: legacyAdmin });
    getRecordsMock.mockResolvedValue(legacyRows);
    renderSettings();

    expect(await screen.findByText('Unresolved offline attendance')).toBeInTheDocument();
    expect(screen.getByText(/role-at-creation is not recorded/i)).toBeInTheDocument();
    expect(screen.getByText(/legacy-1/)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Open Sync Center' })).not.toBeInTheDocument();
    expect(legacyRows[0]).toEqual(expect.objectContaining({ syncStatus: 'PENDING', status: 'PRESENT' }));
  });
});
