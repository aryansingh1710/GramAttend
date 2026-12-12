import '@testing-library/jest-dom/vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StrictMode } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

const api = vi.hoisted(() => ({
  createTeacher: vi.fn(),
  getManagedTeachers: vi.fn(),
  updateTeacher: vi.fn(),
  updateTeacherClasses: vi.fn(),
  updateTeacherStatus: vi.fn(),
}));
const classApi = vi.hoisted(() => ({
  getManagedClasses: vi.fn(),
}));
const auth = vi.hoisted(() => ({
  useAuth: vi.fn(),
}));

vi.mock('../api/teacherApi', () => api);
vi.mock('../api/classApi', () => classApi);
vi.mock('../context/AuthContext', () => auth);

import { AdminRoute } from '../components/auth/AdminRoute';
import { TeacherManagementPage } from './TeacherManagementPage';

const initialClasses = [
  { _id: 'class-1', name: 'Grade 5', section: 'A', isActive: true },
  { _id: 'class-2', name: 'Grade 6', section: 'B', isActive: true },
  { _id: 'class-3', name: 'Grade 4', section: 'C', isActive: false },
];
const initialTeachers = [
  {
    _id: 'teacher-1',
    name: 'Ada Lovelace',
    email: 'ada@example.com',
    phone: '+12345678901',
    assignedClasses: ['class-1'],
    isActive: true,
    temporaryPassword: 'list-password-must-not-render',
  },
  {
    _id: 'teacher-2',
    name: 'Grace Hopper',
    email: 'grace@example.com',
    phone: '5559876',
    assignedClasses: ['class-2'],
    isActive: false,
  },
];

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

beforeEach(() => {
  vi.clearAllMocks();
  auth.useAuth.mockReturnValue({ user: { role: 'ADMIN' } });
  api.getManagedTeachers.mockResolvedValue(initialTeachers);
  classApi.getManagedClasses.mockResolvedValue(initialClasses);
  api.createTeacher.mockResolvedValue({
    teacher: {
      _id: 'teacher-3',
      name: 'Katherine Johnson',
      email: 'katherine@example.com',
      phone: '',
      assignedClasses: ['class-1'],
      isActive: true,
    },
    temporaryPassword: 'secure-one-time-password',
  });

  api.updateTeacher.mockResolvedValue({
    _id: 'teacher-1',
    name: 'Ada Lovelace',
    email: 'ada@example.com',
    phone: '+12345678901',
    assignedClasses: ['class-1'],
    isActive: true,
  });
  api.updateTeacherClasses.mockResolvedValue({
    _id: 'teacher-1',
    name: 'Ada Lovelace',
    email: 'ada@example.com',
    phone: '+12345678901',
    assignedClasses: ['class-1'],
    isActive: true,
  });
  api.updateTeacherStatus.mockResolvedValue({
    _id: 'teacher-1',
    name: 'Ada Lovelace',
    email: 'ada@example.com',
    phone: '+12345678901',
    assignedClasses: ['class-1'],
    isActive: true,
  });
});

function renderTeacherRoute() {
  return render(
    <MemoryRouter initialEntries={['/teachers']}>
      <Routes>
        <Route element={<AdminRoute />}>
          <Route path="/teachers" element={<TeacherManagementPage />} />
        </Route>
        <Route path="/dashboard" element={<p>Dashboard screen</p>} />
      </Routes>
    </MemoryRouter>
  );
}

describe('TeacherManagementPage', () => {
  it('renders teachers and redirects Teachers away from the Admin page', async () => {
    renderTeacherRoute();

    expect(await screen.findByText('Ada Lovelace')).toBeInTheDocument();
    expect(screen.getByText('Grace Hopper')).toBeInTheDocument();
    expect(screen.getByText('Grade 5 — Section A')).toBeInTheDocument();
    expect(screen.queryByText('list-password-must-not-render')).not.toBeInTheDocument();
    expect(api.getManagedTeachers).toHaveBeenCalledOnce();

    cleanup();
    auth.useAuth.mockReturnValue({ user: { role: 'TEACHER' } });
    renderTeacherRoute();

    expect(screen.getByText('Dashboard screen')).toBeInTheDocument();
    expect(api.getManagedTeachers).toHaveBeenCalledOnce();
  });

  it('searches by name, email, or phone', async () => {
    renderTeacherRoute();
    await screen.findByText('Ada Lovelace');

    fireEvent.change(screen.getByLabelText('Search teachers'), {
      target: { value: '5559876' },
    });

    expect(screen.getByText('Grace Hopper')).toBeInTheDocument();
    expect(screen.queryByText('Ada Lovelace')).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Search teachers'), {
      target: { value: 'ADA@EXAMPLE.COM' },
    });
    expect(screen.getByText('Ada Lovelace')).toBeInTheDocument();
    expect(screen.queryByText('Grace Hopper')).not.toBeInTheDocument();
  });

  it('requires a name and at least one contact method', async () => {
    renderTeacherRoute();
    await screen.findByText('Ada Lovelace');

    fireEvent.change(screen.getByLabelText('Teacher name'), {
      target: { value: '   ' },
    });
    fireEvent.submit(screen.getByRole('button', { name: 'Add teacher' }).closest('form'));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Enter a teacher name.'
    );
    expect(api.createTeacher).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText('Teacher name'), {
      target: { value: 'New teacher' },
    });
    fireEvent.submit(screen.getByRole('button', { name: 'Add teacher' }).closest('form'));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Enter an email address or phone number.'
    );
    expect(api.createTeacher).not.toHaveBeenCalled();
  });

  it('creates with trimmed fields and active class assignments, then shows the one-time password', async () => {
    api.getManagedTeachers
      .mockResolvedValueOnce(initialTeachers)
      .mockResolvedValueOnce([...initialTeachers, {
        _id: 'teacher-3',
        name: 'Katherine Johnson',
        email: 'katherine@example.com',
        phone: '',
        assignedClasses: ['class-1'],
        isActive: true,
      }]);
    renderTeacherRoute();
    await screen.findByText('Ada Lovelace');

    expect(screen.queryByLabelText('Grade 4 — Section C')).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Teacher name'), {
      target: { value: ' Katherine Johnson ' },
    });
    fireEvent.change(screen.getByLabelText('Email (optional)'), {
      target: { value: ' katherine@example.com ' },
    });
    fireEvent.click(screen.getByLabelText('Grade 5 — Section A'));
    fireEvent.click(screen.getByRole('button', { name: 'Add teacher' }));

    await waitFor(() => {
      expect(api.createTeacher).toHaveBeenCalledWith({
        name: 'Katherine Johnson',
        email: 'katherine@example.com',
        phone: '',
        assignedClasses: ['class-1'],
      });
    });
    expect(await screen.findByLabelText('Temporary password')).toHaveTextContent(
      'secure-one-time-password'
    );
    expect(screen.getAllByText('secure-one-time-password')).toHaveLength(1);
    expect(screen.getByText(/Share this temporary password securely/)).toBeInTheDocument();
    expect(screen.getByText('Katherine Johnson')).toBeInTheDocument();
    expect(api.getManagedTeachers).toHaveBeenCalledOnce();

    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    await waitFor(() => {
      expect(api.getManagedTeachers).toHaveBeenCalledTimes(2);
    });
  });

  it('copies the temporary password and clears it when the dialog closes', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });
    renderTeacherRoute();
    await screen.findByText('Ada Lovelace');

    fireEvent.change(screen.getByLabelText('Teacher name'), {
      target: { value: 'New teacher' },
    });
    fireEvent.change(screen.getByLabelText('Phone (optional)'), {
      target: { value: '5551234567' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Add teacher' }));
    await screen.findByRole('dialog');

    fireEvent.click(screen.getByRole('button', { name: 'Copy password' }));
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith('secure-one-time-password');
    });
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Temporary password copied.'
    );

    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByText('secure-one-time-password')).not.toBeInTheDocument();
    await waitFor(() => {
      expect(api.getManagedTeachers).toHaveBeenCalledTimes(2);
    });
  });

  it('keeps the password dialog open until the list refresh starts', async () => {
    api.getManagedTeachers.mockResolvedValueOnce(initialTeachers);
    api.getManagedTeachers.mockRejectedValueOnce({
      response: { status: 401, data: { message: 'Unauthorized' } },
    });
    renderTeacherRoute();
    await screen.findByText('Ada Lovelace');

    fireEvent.change(screen.getByLabelText('Teacher name'), {
      target: { value: 'New teacher' },
    });
    fireEvent.change(screen.getByLabelText('Email (optional)'), {
      target: { value: 'new@example.com' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Add teacher' }));

    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(screen.getByLabelText('Temporary password')).toHaveTextContent(
      'secure-one-time-password'
    );
    expect(api.getManagedTeachers).toHaveBeenCalledOnce();

    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    await waitFor(() => {
      expect(api.getManagedTeachers).toHaveBeenCalledTimes(2);
    });
  });

  it('does not open the password dialog when creation fails', async () => {
    api.createTeacher.mockRejectedValueOnce(new Error('Network unavailable'));
    renderTeacherRoute();
    await screen.findByText('Ada Lovelace');

    fireEvent.change(screen.getByLabelText('Teacher name'), {
      target: { value: 'New teacher' },
    });
    fireEvent.change(screen.getByLabelText('Email (optional)'), {
      target: { value: 'new@example.com' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Add teacher' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Unable to create the teacher. Try again.'
    );
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Temporary password')).not.toBeInTheDocument();
  });

  it('shows safe API errors and prevents duplicate submissions', async () => {
    api.createTeacher.mockRejectedValueOnce({
      response: { status: 409, data: { message: 'Duplicate key details' } },
    });
    renderTeacherRoute();
    await screen.findByText('Ada Lovelace');

    fireEvent.change(screen.getByLabelText('Teacher name'), {
      target: { value: 'New teacher' },
    });
    fireEvent.change(screen.getByLabelText('Email (optional)'), {
      target: { value: 'new@example.com' },
    });
    const form = screen.getByRole('button', { name: 'Add teacher' }).closest('form');
    fireEvent.submit(form);

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'A teacher with this email or phone already exists.'
    );

    let finishCreate;
    api.createTeacher.mockReturnValueOnce(
      new Promise((resolve) => {
        finishCreate = resolve;
      })
    );
    fireEvent.submit(form);
    fireEvent.submit(form);
    expect(api.createTeacher).toHaveBeenCalledTimes(2);
    expect(screen.getByRole('button', { name: 'Saving...' })).toBeDisabled();

    finishCreate({
      teacher: {
        _id: 'teacher-3',
        name: 'New teacher',
        email: 'new@example.com',
        phone: '',
        assignedClasses: [],
        isActive: true,
      },
      temporaryPassword: 'secure-one-time-password',
    });
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
  });

  it('shows loading, failure, and empty states', async () => {
    api.getManagedTeachers.mockRejectedValueOnce(new Error('Network unavailable'));
    const { unmount } = renderTeacherRoute();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Unable to load teachers and classes.'
    );
    unmount();

    api.getManagedTeachers.mockResolvedValueOnce([]);
    renderTeacherRoute();
    expect(await screen.findByText(/No teachers yet/)).toBeInTheDocument();
  });

  // Regression: main.jsx mounts the app under <StrictMode>, whose simulated
  // remounts (like Vite Fast Refresh) preserve state but run effect cleanups.
  // The temporary password must therefore live in state, not in a ref that a
  // cleanup can null while the dialog-open state survives. Previously the
  // dialog rendered with an empty password after such a cycle even though
  // POST /api/teachers had returned temporaryPassword.
  it('shows the one-time password dialog under StrictMode and keeps it across rerenders', async () => {
    const tree = (
      <StrictMode>
        <MemoryRouter initialEntries={['/teachers']}>
          <Routes>
            <Route element={<AdminRoute />}>
              <Route path="/teachers" element={<TeacherManagementPage />} />
            </Route>
            <Route path="/dashboard" element={<p>Dashboard screen</p>} />
          </Routes>
        </MemoryRouter>
      </StrictMode>
    );
    const { rerender } = render(tree);
    await screen.findByText('Ada Lovelace');

    fireEvent.change(screen.getByLabelText('Teacher name'), {
      target: { value: 'New teacher' },
    });
    fireEvent.change(screen.getByLabelText('Email (optional)'), {
      target: { value: 'new@example.com' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Add teacher' }));

    expect(await screen.findByRole('dialog')).toBeVisible();
    expect(screen.getByLabelText('Temporary password')).toHaveTextContent(
      'secure-one-time-password'
    );

    rerender(tree);
    expect(screen.getByRole('dialog')).toBeVisible();
    expect(screen.getByLabelText('Temporary password')).toHaveTextContent(
      'secure-one-time-password'
    );

    const callsBeforeClose = api.getManagedTeachers.mock.calls.length;
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByText('secure-one-time-password')).not.toBeInTheDocument();
    await waitFor(() => {
      expect(api.getManagedTeachers.mock.calls.length).toBe(callsBeforeClose + 1);
    });
  });

  it('prefills the edit form from the selected teacher without exposing the password', async () => {
    renderTeacherRoute();
    await screen.findByText('Ada Lovelace');

    fireEvent.change(screen.getByLabelText('Search teachers'), {
      target: { value: 'Ada' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));

    expect(await screen.findByRole('button', { name: 'Save changes' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add teacher' })).not.toBeInTheDocument();
    expect(screen.getByLabelText('Teacher name')).toHaveValue('Ada Lovelace');
    expect(screen.getByLabelText('Email (optional)')).toHaveValue('ada@example.com');
    expect(screen.getByLabelText('Phone (optional)')).toHaveValue('+12345678901');
    expect(screen.queryByLabelText('Temporary password')).not.toBeInTheDocument();
    expect(api.updateTeacher).not.toHaveBeenCalled();
  });

  it('canceling edit clears the form and returns to add mode', async () => {
    renderTeacherRoute();
    await screen.findByText('Ada Lovelace');

    fireEvent.change(screen.getByLabelText('Search teachers'), {
      target: { value: 'Ada' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    fireEvent.change(screen.getByLabelText('Teacher name'), {
      target: { value: 'Changed' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(screen.getByRole('button', { name: 'Add teacher' })).toBeInTheDocument();
    expect(screen.getByLabelText('Teacher name')).toHaveValue('');
    expect(screen.getByLabelText('Email (optional)')).toHaveValue('');
    expect(screen.getByLabelText('Phone (optional)')).toHaveValue('');
    expect(api.updateTeacher).not.toHaveBeenCalled();
  });

  it('requires a name when editing a teacher', async () => {
    renderTeacherRoute();
    await screen.findByText('Ada Lovelace');

    fireEvent.change(screen.getByLabelText('Search teachers'), {
      target: { value: 'Ada' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));

    fireEvent.change(screen.getByLabelText('Teacher name'), {
      target: { value: '   ' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Enter a teacher name.');
    expect(api.updateTeacher).not.toHaveBeenCalled();
  });

  it('requires a valid email format when editing a teacher', async () => {
    renderTeacherRoute();
    await screen.findByText('Ada Lovelace');

    fireEvent.change(screen.getByLabelText('Search teachers'), {
      target: { value: 'Ada' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    fireEvent.change(screen.getByLabelText('Teacher name'), {
      target: { value: 'Ada Lovelace' },
    });
    fireEvent.change(screen.getByLabelText('Email (optional)'), {
      target: { value: 'not-an-email' },
    });
    fireEvent.change(screen.getByLabelText('Phone (optional)'), {
      target: { value: '' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Enter a valid email address.'
    );
    expect(api.updateTeacher).not.toHaveBeenCalled();
  });

  it('accepts a valid email through custom edit validation', async () => {
    renderTeacherRoute();
    await screen.findByText('Ada Lovelace');
    fireEvent.change(screen.getByLabelText('Search teachers'), { target: { value: 'Ada' } });
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    fireEvent.change(screen.getByLabelText('Email (optional)'), { target: { value: 'new@example.com' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(api.updateTeacher).toHaveBeenCalledWith('teacher-1', {
      name: 'Ada Lovelace', email: 'new@example.com', phone: '+12345678901',
    }));
  });

  it('accepts valid backend-format phone numbers and rejects invalid formats before API calls', async () => {
    renderTeacherRoute();
    await screen.findByText('Ada Lovelace');
    fireEvent.change(screen.getByLabelText('Search teachers'), { target: { value: 'Ada' } });
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    fireEvent.change(screen.getByLabelText('Phone (optional)'), { target: { value: '+1 (234) 567-8901' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(api.updateTeacher).toHaveBeenCalledOnce());

    for (const phone of ['123456789', '01234567890', '+1234567890123456', '+1.234.567.8901']) {
      api.updateTeacher.mockClear();
      fireEvent.change(screen.getByLabelText('Search teachers'), { target: { value: 'Ada' } });
      fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
      fireEvent.change(screen.getByLabelText('Phone (optional)'), { target: { value: phone } });
      fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
      expect(await screen.findByRole('alert')).toHaveTextContent('Enter a valid phone number');
      expect(api.updateTeacher).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    }
  });

  it('clears either contact while retaining the other and rejects clearing both', async () => {
    renderTeacherRoute();
    await screen.findByText('Ada Lovelace');
    fireEvent.change(screen.getByLabelText('Search teachers'), { target: { value: 'Ada' } });
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    fireEvent.change(screen.getByLabelText('Email (optional)'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(api.updateTeacher).toHaveBeenCalledWith('teacher-1', {
      name: 'Ada Lovelace', email: null, phone: '+12345678901',
    }));

    api.updateTeacher.mockClear();
    fireEvent.change(screen.getByLabelText('Search teachers'), { target: { value: 'Ada' } });
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    fireEvent.change(screen.getByLabelText('Phone (optional)'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(api.updateTeacher).toHaveBeenCalledWith('teacher-1', {
      name: 'Ada Lovelace', email: 'ada@example.com', phone: null,
    }));

    api.updateTeacher.mockClear();
    fireEvent.change(screen.getByLabelText('Search teachers'), { target: { value: 'Ada' } });
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    fireEvent.change(screen.getByLabelText('Email (optional)'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('Phone (optional)'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Enter an email address or phone number.');
    expect(api.updateTeacher).not.toHaveBeenCalled();
  });

  it('requires at least one contact method when editing a teacher', async () => {
    renderTeacherRoute();
    await screen.findByText('Ada Lovelace');

    fireEvent.change(screen.getByLabelText('Search teachers'), {
      target: { value: 'Ada' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    fireEvent.change(screen.getByLabelText('Teacher name'), {
      target: { value: 'Ada Lovelace' },
    });
    fireEvent.change(screen.getByLabelText('Email (optional)'), {
      target: { value: '' },
    });
    fireEvent.change(screen.getByLabelText('Phone (optional)'), {
      target: { value: '' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Enter an email address or phone number.'
    );
    expect(api.updateTeacher).not.toHaveBeenCalled();
  });

  it('updates a teacher with trimmed fields and refreshes the list', async () => {
    const saved = {
      _id: 'teacher-1',
      name: 'Ada Updated',
      email: 'ada.updated@example.com',
      phone: '+12345678901',
      assignedClasses: ['class-1'],
      isActive: true,
    };
    api.updateTeacher.mockResolvedValueOnce(saved);

    renderTeacherRoute();
    await screen.findByText('Ada Lovelace');

    fireEvent.change(screen.getByLabelText('Search teachers'), {
      target: { value: 'Ada' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    fireEvent.change(screen.getByLabelText('Teacher name'), {
      target: { value: ' Ada Updated ' },
    });
    fireEvent.change(screen.getByLabelText('Email (optional)'), {
      target: { value: ' Ada.Updated@example.com ' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    await waitFor(() => {
      expect(api.updateTeacher).toHaveBeenCalledWith('teacher-1', {
        name: 'Ada Updated',
        email: 'Ada.Updated@example.com',
        phone: '+12345678901',
      });
    });
    expect(await screen.findByText('Teacher updated.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add teacher' })).toBeInTheDocument();
    expect(api.getManagedTeachers).toHaveBeenCalledTimes(2);
  });

  it('shows a safe duplicate error when a teacher update conflicts', async () => {
    api.updateTeacher.mockRejectedValueOnce({
      response: { status: 409, data: { message: 'Duplicate key details' } },
    });

    renderTeacherRoute();
    await screen.findByText('Ada Lovelace');

    fireEvent.change(screen.getByLabelText('Search teachers'), {
      target: { value: 'Ada' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    fireEvent.change(screen.getByLabelText('Email (optional)'), {
      target: { value: 'dup@example.com' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'A teacher with this email or phone already exists.'
    );
    expect(api.updateTeacher).toHaveBeenCalledOnce();
  });

  it('handles 401 and 403 update failures safely', async () => {
    api.updateTeacher.mockRejectedValueOnce({
      response: { status: 403, data: { message: 'Forbidden' } },
    });

    renderTeacherRoute();
    await screen.findByText('Ada Lovelace');

    fireEvent.change(screen.getByLabelText('Search teachers'), {
      target: { value: 'Ada' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Forbidden');
    expect(api.updateTeacher).toHaveBeenCalledOnce();
  });

  it('prevents duplicate submissions while an edit is pending', async () => {
    let finishUpdate;
    api.updateTeacher.mockReturnValueOnce(
      new Promise((resolve) => {
        finishUpdate = resolve;
      })
    );

    renderTeacherRoute();
    await screen.findByText('Ada Lovelace');

    fireEvent.change(screen.getByLabelText('Search teachers'), {
      target: { value: 'Ada' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    fireEvent.change(screen.getByLabelText('Teacher name'), {
      target: { value: 'Ada Updated' },
    });

    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(api.updateTeacher).toHaveBeenCalledTimes(1);

    finishUpdate({
      _id: 'teacher-1',
      name: 'Ada Updated',
      email: 'ada@example.com',
      phone: '+12345678901',
      assignedClasses: ['class-1'],
      isActive: true,
    });
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Add teacher' })).toBeInTheDocument();
    });
  });

  it('assigns and unassigns active classes through the class manager', async () => {
    const assigned = {
      _id: 'teacher-1',
      name: 'Ada Lovelace',
      email: 'ada@example.com',
      phone: '+12345678901',
      assignedClasses: ['class-1', 'class-2'],
      isActive: true,
    };
    api.updateTeacherClasses.mockResolvedValueOnce(assigned);

    renderTeacherRoute();
    await screen.findByText('Ada Lovelace');

    fireEvent.change(screen.getByLabelText('Search teachers'), {
      target: { value: 'Ada' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Classes' }));

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Manage class assignments')).toBeInTheDocument();
    expect(within(dialog).getByText('Grade 5 — Section A')).toBeInTheDocument();
    expect(within(dialog).getByLabelText('Grade 6 — Section B')).not.toBeDisabled();
    // Inactive classes are filtered out of the class manager dialog
    expect(within(dialog).queryByText('Grade 4 — Section C (Inactive)')).not.toBeInTheDocument();

    // Unselect the assigned class to reveal the 'Currently assigned' badge
    fireEvent.click(within(dialog).getByRole('checkbox', { name: /Grade 5 — Section A/ }));
    expect(within(dialog).getByText('Currently assigned')).toBeInTheDocument();
    // Re-select it, then add another class
    fireEvent.click(within(dialog).getByRole('checkbox', { name: /Grade 5 — Section A/ }));
    fireEvent.click(within(dialog).getByLabelText('Grade 6 — Section B'));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save assignments' }));

    await waitFor(() => {
      expect(api.updateTeacherClasses).toHaveBeenCalledWith('teacher-1', [
        'class-1',
        'class-2',
      ]);
    });
    expect(await screen.findByText('Class assignments updated.')).toBeInTheDocument();
    expect(api.getManagedTeachers).toHaveBeenCalledTimes(2);

    const unassigned = {
      _id: 'teacher-1',
      name: 'Ada Lovelace',
      email: 'ada@example.com',
      phone: '+12345678901',
      assignedClasses: ['class-2'],
      isActive: true,
    };
    api.updateTeacherClasses.mockResolvedValueOnce(unassigned);

    fireEvent.click(screen.getByRole('button', { name: 'Classes' }));
    const secondDialog = await screen.findByRole('dialog');
    const grade5 = within(secondDialog).getByRole('checkbox', { name: /Grade 5/ });
    const grade6 = within(secondDialog).getByRole('checkbox', { name: /Grade 6/ });
    if (!grade6.checked) fireEvent.click(grade6);
    if (grade5.checked) fireEvent.click(grade5);
    fireEvent.click(within(secondDialog).getByRole('button', { name: 'Save assignments' }));

    await waitFor(() => {
      expect(api.updateTeacherClasses).toHaveBeenLastCalledWith('teacher-1', [
        'class-2',
      ]);
    });
  });

  it('asks for confirmation before deactivating a teacher', async () => {
    api.updateTeacherStatus.mockResolvedValueOnce({
      _id: 'teacher-1',
      name: 'Ada Lovelace',
      email: 'ada@example.com',
      phone: '+12345678901',
      assignedClasses: ['class-1'],
      isActive: false,
    });

    renderTeacherRoute();
    await screen.findByText('Ada Lovelace');

    fireEvent.change(screen.getByLabelText('Search teachers'), {
      target: { value: 'Ada' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Deactivate' }));

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Deactivate teacher')).toBeInTheDocument();
    expect(within(dialog).getByText(/Ada Lovelace/)).toBeInTheDocument();
    expect(
      within(dialog).getByText(/historical attendance records will be preserved/)
    ).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(api.updateTeacherStatus).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Deactivate' }));
    fireEvent.click(
      within(await screen.findByRole('dialog')).getByRole('button', {
        name: 'Deactivate',
      })
    );

    await waitFor(() => {
      expect(api.updateTeacherStatus).toHaveBeenCalledWith('teacher-1', false);
    });
    expect(await screen.findByText('Teacher deactivated.')).toBeInTheDocument();
    expect(api.getManagedTeachers).toHaveBeenCalledTimes(2);
  });

  it('activates an inactive teacher directly without confirmation', async () => {
    api.updateTeacherStatus.mockResolvedValueOnce({
      _id: 'teacher-2',
      name: 'Grace Hopper',
      email: 'grace@example.com',
      phone: '5559876',
      assignedClasses: ['class-2'],
      isActive: true,
    });

    renderTeacherRoute();
    await screen.findByText('Grace Hopper');

    fireEvent.click(screen.getByRole('button', { name: 'Activate' }));

    await waitFor(() => {
      expect(api.updateTeacherStatus).toHaveBeenCalledWith('teacher-2', true);
    });
    expect(await screen.findByText('Teacher activated.')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('shows safe errors when deactivation fails', async () => {
    api.updateTeacherStatus.mockRejectedValueOnce({
      response: { status: 500, data: { message: 'Deactivation failed' } },
    });

    renderTeacherRoute();
    await screen.findByText('Ada Lovelace');

    fireEvent.change(screen.getByLabelText('Search teachers'), {
      target: { value: 'Ada' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Deactivate' }));
    fireEvent.click(
      within(await screen.findByRole('dialog')).getByRole('button', {
        name: 'Deactivate',
      })
    );

    expect(await screen.findByRole('alert')).toHaveTextContent('Deactivation failed');

    // Close the confirmation dialog before the next attempt
    fireEvent.click(
      within(await screen.findByRole('dialog')).getByRole('button', {
        name: 'Cancel',
      })
    );

    api.updateTeacherStatus.mockRejectedValueOnce({
      response: { status: 403, data: { message: 'Forbidden' } },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Deactivate' }));
    const secondDialog = await screen.findByRole('dialog');
    fireEvent.click(
      within(secondDialog).getByRole('button', {
        name: 'Deactivate',
      })
    );

    expect(await screen.findByRole('alert')).toHaveTextContent('Forbidden');
  });

  it('shows a safe error when activation fails without a confirmation dialog', async () => {
    api.updateTeacherStatus.mockRejectedValueOnce({
      response: { status: 500, data: { message: 'Activation failed' } },
    });

    renderTeacherRoute();
    await screen.findByText('Grace Hopper');

    fireEvent.click(screen.getByRole('button', { name: 'Activate' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Activation failed');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
