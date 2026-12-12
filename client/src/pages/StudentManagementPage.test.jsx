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
import { MemoryRouter, Route, Routes } from 'react-router-dom';

const api = vi.hoisted(() => ({
  createStudent: vi.fn(),
  getManagedStudents: vi.fn(),
  updateStudent: vi.fn(),
  updateStudentStatus: vi.fn(),
}));
const classApi = vi.hoisted(() => ({
  getManagedClasses: vi.fn(),
}));
const auth = vi.hoisted(() => ({
  useAuth: vi.fn(),
}));

vi.mock('../api/studentApi', () => api);
vi.mock('../api/classApi', () => classApi);
vi.mock('../context/AuthContext', () => auth);

import { AdminRoute } from '../components/auth/AdminRoute';
import { StudentManagementPage } from './StudentManagementPage';

const initialClasses = [
  { _id: 'class-1', name: 'Grade 5', section: 'A', isActive: true },
  { _id: 'class-2', name: 'Grade 6', section: 'B', isActive: true },
  { _id: 'class-3', name: 'Grade 4', section: 'C', isActive: false },
];
const initialStudents = [
  {
    _id: 'student-1',
    name: 'Ada Lovelace',
    rollNumber: '12',
    classId: 'class-1',
    isActive: true,
  },
  {
    _id: 'student-2',
    name: 'Grace Hopper',
    rollNumber: '4',
    classId: 'class-2',
    isActive: false,
  },
];

afterEach(cleanup);

beforeEach(() => {
  vi.clearAllMocks();
  auth.useAuth.mockReturnValue({ user: { role: 'ADMIN' } });
  api.getManagedStudents.mockResolvedValue(initialStudents);
  classApi.getManagedClasses.mockResolvedValue(initialClasses);
  api.createStudent.mockImplementation(async (record) => ({
    _id: 'student-3',
    ...record,
    isActive: true,
  }));
  api.updateStudent.mockImplementation(async (id, record) => ({
    ...initialStudents.find((item) => item._id === id),
    ...record,
  }));
  api.updateStudentStatus.mockImplementation(async (id, isActive) => ({
    ...initialStudents.find((item) => item._id === id),
    isActive,
  }));
});

function renderStudentRoute() {
  return render(
    <MemoryRouter initialEntries={['/students']}>
      <Routes>
        <Route element={<AdminRoute />}>
          <Route path="/students" element={<StudentManagementPage />} />
        </Route>
        <Route path="/dashboard" element={<p>Dashboard screen</p>} />
      </Routes>
    </MemoryRouter>
  );
}

describe('StudentManagementPage', () => {
  it('allows Admins and redirects Teachers away from the page', async () => {
    renderStudentRoute();

    expect(await screen.findByText('Ada Lovelace')).toBeInTheDocument();
    expect(api.getManagedStudents).toHaveBeenCalledOnce();

    cleanup();
    auth.useAuth.mockReturnValue({ user: { role: 'TEACHER' } });
    renderStudentRoute();

    expect(screen.getByText('Dashboard screen')).toBeInTheDocument();
    expect(api.getManagedStudents).toHaveBeenCalledOnce();
  });

  it('creates a student with trimmed fields and no protected fields', async () => {
    renderStudentRoute();
    await screen.findByText('Ada Lovelace');

    fireEvent.change(screen.getByLabelText('Student name'), {
      target: { value: '  Katherine Johnson  ' },
    });
    fireEvent.change(screen.getByLabelText('Roll number'), {
      target: { value: ' 24 ' },
    });
    fireEvent.change(screen.getByLabelText('Class', { selector: 'select' }), {
      target: { value: 'class-2' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Add student' }));

    await waitFor(() => {
      expect(api.createStudent).toHaveBeenCalledWith({
        name: 'Katherine Johnson',
        rollNumber: '24',
        classId: 'class-2',
      });
    });
    expect(await screen.findByText('Student created.')).toBeInTheDocument();
    expect(screen.getByText('Katherine Johnson')).toBeInTheDocument();
  });

  it('edits student details', async () => {
    renderStudentRoute();
    await screen.findByText('Ada Lovelace');

    fireEvent.click(screen.getAllByRole('button', { name: 'Edit' })[0]);
    fireEvent.change(screen.getByLabelText('Student name'), {
      target: { value: 'Ada Byron' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    await waitFor(() => {
      expect(api.updateStudent).toHaveBeenCalledWith('student-1', {
        name: 'Ada Byron',
        rollNumber: '12',
        classId: 'class-1',
      });
    });
    expect(await screen.findByText('Student updated.')).toBeInTheDocument();
    expect(screen.getByText('Ada Byron')).toBeInTheDocument();
  });

  it('filters by class and searches names or roll numbers', async () => {
    renderStudentRoute();
    await screen.findByText('Ada Lovelace');
    expect(screen.getByText('Grace Hopper')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Filter by class'), {
      target: { value: 'class-1' },
    });
    expect(screen.getByText('Ada Lovelace')).toBeInTheDocument();
    expect(screen.queryByText('Grace Hopper')).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Filter by class'), {
      target: { value: '' },
    });
    fireEvent.change(screen.getByLabelText('Search students'), {
      target: { value: '4' },
    });
    expect(screen.getByText('Grace Hopper')).toBeInTheDocument();
    expect(screen.queryByText('Ada Lovelace')).not.toBeInTheDocument();
  });

  it('activates and deactivates students', async () => {
    renderStudentRoute();
    await screen.findByText('Ada Lovelace');

    fireEvent.click(
      within(screen.getByText('Ada Lovelace').closest('li')).getByRole(
        'button',
        { name: 'Deactivate' }
      )
    );
    await waitFor(() => {
      expect(api.updateStudentStatus).toHaveBeenCalledWith('student-1', false);
    });
    expect(await screen.findByText('Student deactivated.')).toBeInTheDocument();

    fireEvent.click(
      within(screen.getByText('Grace Hopper').closest('li')).getByRole(
        'button',
        { name: 'Activate' }
      )
    );
    await waitFor(() => {
      expect(api.updateStudentStatus).toHaveBeenCalledWith('student-2', true);
    });
    expect(await screen.findByText('Student activated.')).toBeInTheDocument();
  });

  it('explains duplicate roll number conflicts', async () => {
    api.createStudent.mockRejectedValueOnce({
      response: { status: 409, data: { message: 'Conflict' } },
    });
    renderStudentRoute();
    await screen.findByText('Ada Lovelace');

    fireEvent.change(screen.getByLabelText('Student name'), {
      target: { value: 'New student' },
    });
    fireEvent.change(screen.getByLabelText('Roll number'), {
      target: { value: '12' },
    });
    fireEvent.change(screen.getByLabelText('Class', { selector: 'select' }), {
      target: { value: 'class-1' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Add student' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'already exists in this class'
    );
  });

  it('prevents repeated submissions while a request is pending', async () => {
    let finishCreate;
    api.createStudent.mockReturnValueOnce(
      new Promise((resolve) => {
        finishCreate = resolve;
      })
    );
    renderStudentRoute();
    await screen.findByText('Ada Lovelace');

    fireEvent.change(screen.getByLabelText('Student name'), {
      target: { value: 'New student' },
    });
    fireEvent.change(screen.getByLabelText('Roll number'), {
      target: { value: '20' },
    });
    fireEvent.change(screen.getByLabelText('Class', { selector: 'select' }), {
      target: { value: 'class-1' },
    });
    const form = screen.getByRole('button', { name: 'Add student' }).closest('form');
    fireEvent.submit(form);
    fireEvent.submit(form);

    expect(api.createStudent).toHaveBeenCalledOnce();
    expect(screen.getByRole('button', { name: 'Saving...' })).toBeDisabled();

    finishCreate({
      _id: 'student-3',
      name: 'New student',
      rollNumber: '20',
      classId: 'class-1',
      isActive: true,
    });
    expect(await screen.findByText('Student created.')).toBeInTheDocument();
  });

  it('shows loading, errors, and empty states', async () => {
    api.getManagedStudents.mockRejectedValueOnce(new Error('Network unavailable'));
    const { unmount } = renderStudentRoute();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Unable to load students.'
    );
    unmount();

    api.getManagedStudents.mockResolvedValueOnce([]);
    renderStudentRoute();
    expect(await screen.findByText(/No students yet/)).toBeInTheDocument();
  });
});
