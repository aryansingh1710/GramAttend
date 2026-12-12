import 'fake-indexeddb/auto';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider, USER_STORAGE_KEY, useAuth } from './AuthContext';
import { TOKEN_STORAGE_KEY } from '../api/axios';
import {
  getAttendanceById,
  SYNC_STATUSES,
  upsertLocalAttendance,
} from '../db/indexedDb';

const { getCurrentUser, loginUser, logoutUser } = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  loginUser: vi.fn(),
  logoutUser: vi.fn(),
}));

vi.mock('../api/authApi', () => ({ getCurrentUser, loginUser, logoutUser }));

function AuthStateProbe() {
  const auth = useAuth();
  return (
    <div>
      <span data-testid="user">{auth.user?.id || 'signed-out'}</span>
      <span data-testid="notice">{auth.logoutNotice}</span>
      <button onClick={() => auth.logout()}>Sign out</button>
    </div>
  );
}

describe('AuthContext logout', () => {
  beforeEach(() => {
    cleanup();
    vi.clearAllMocks();
    localStorage.clear();
    getCurrentUser.mockResolvedValue({ user: { id: 'user-1', role: 'TEACHER' } });
    logoutUser.mockResolvedValue({ status: 'success' });
  });

  afterEach(() => localStorage.clear());

  async function signInLocally() {
    localStorage.setItem(TOKEN_STORAGE_KEY, 'current-jwt');
    localStorage.setItem(USER_STORAGE_KEY, JSON.stringify({ id: 'user-1' }));
    render(<AuthProvider><AuthStateProbe /></AuthProvider>);
    await waitFor(() => expect(screen.getByTestId('user').textContent).toBe('user-1'));
  }

  it.each([
    ['success', null],
    ['already revoked', Object.assign(new Error('Unauthorized'), { response: { status: 401 } })],
    ['network failure', new Error('Network unavailable')],
    ['server failure', Object.assign(new Error('Server error'), { response: { status: 503 } })],
  ])('clears local authentication on %s and preserves offline attendance storage', async (_label, failure) => {
    await signInLocally();
    localStorage.setItem('offline-attendance-test-record', 'preserve-me');
    if (failure) logoutUser.mockRejectedValueOnce(failure);

    await act(async () => { screen.getByRole('button', { name: 'Sign out' }).click(); });

    expect(logoutUser).toHaveBeenCalledWith('current-jwt');
    expect(localStorage.getItem(TOKEN_STORAGE_KEY)).toBeNull();
    expect(localStorage.getItem(USER_STORAGE_KEY)).toBeNull();
    expect(screen.getByTestId('user').textContent).toBe('signed-out');
    expect(localStorage.getItem('offline-attendance-test-record')).toBe('preserve-me');
    if (failure?.response?.status === 401) {
      expect(screen.getByTestId('notice').textContent).toBe('');
    } else if (failure) {
      expect(screen.getByTestId('notice').textContent).toContain('Local sign-out completed');
    } else {
      expect(screen.getByTestId('notice').textContent).toBe('');
    }
  });

  it('starts revocation with the captured token before clearing local storage', async () => {
    await signInLocally();
    logoutUser.mockImplementationOnce(() => {
      expect(localStorage.getItem(TOKEN_STORAGE_KEY)).toBe('current-jwt');
      return Promise.resolve({ status: 'success' });
    });

    await act(async () => { screen.getByRole('button', { name: 'Sign out' }).click(); });
    expect(localStorage.getItem(TOKEN_STORAGE_KEY)).toBeNull();
  });

  it('preserves an IndexedDB attendance record and clears auth storage on logout', async () => {
    const attendanceBefore = await upsertLocalAttendance({
      schoolId: 'logout-test-school',
      userId: 'user-1',
      classId: 'logout-test-class',
      studentId: 'logout-test-student',
      date: '2026-12-10',
      status: 'PRESENT',
    });
    const recordBefore = await getAttendanceById(attendanceBefore.clientRecordId);
    expect(recordBefore.syncStatus).toBe(SYNC_STATUSES.PENDING);

    localStorage.setItem(TOKEN_STORAGE_KEY, 'current-jwt');
    localStorage.setItem(USER_STORAGE_KEY, JSON.stringify({ id: 'user-1' }));
    render(<AuthProvider><AuthStateProbe /></AuthProvider>);
    await waitFor(() => expect(screen.getByTestId('user').textContent).toBe('user-1'));

    await act(async () => {
      screen.getByRole('button', { name: 'Sign out' }).click();
    });

    const recordAfter = await getAttendanceById(attendanceBefore.clientRecordId);
    expect(recordAfter).toEqual(recordBefore);
    expect(recordAfter.syncStatus).toBe(SYNC_STATUSES.PENDING);
    expect(localStorage.getItem(TOKEN_STORAGE_KEY)).toBeNull();
    expect(localStorage.getItem(USER_STORAGE_KEY)).toBeNull();
    expect(screen.getByTestId('user').textContent).toBe('signed-out');
  });
});
