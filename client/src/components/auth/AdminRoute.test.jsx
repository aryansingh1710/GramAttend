import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

const { useAuthMock } = vi.hoisted(() => ({ useAuthMock: vi.fn() }));
vi.mock('../../context/AuthContext', () => ({ useAuth: useAuthMock }));

import { AdminRoute } from './AdminRoute';

afterEach(cleanup);

function renderRoute(role) {
  useAuthMock.mockReturnValue({ user: { role } });
  return render(
    <MemoryRouter initialEntries={['/classes']}>
      <Routes>
        <Route element={<AdminRoute />}>
          <Route path="/classes" element={<p>Class management screen</p>} />
        </Route>
        <Route path="/dashboard" element={<p>Dashboard screen</p>} />
      </Routes>
    </MemoryRouter>
  );
}

describe('AdminRoute', () => {
  it('allows ADMIN users to access the protected page', () => {
    renderRoute('ADMIN');
    expect(screen.getByText('Class management screen')).toBeInTheDocument();
  });

  it('redirects TEACHER users away from the protected page', () => {
    renderRoute('TEACHER');
    expect(screen.getByText('Dashboard screen')).toBeInTheDocument();
    expect(screen.queryByText('Class management screen')).not.toBeInTheDocument();
  });
});
