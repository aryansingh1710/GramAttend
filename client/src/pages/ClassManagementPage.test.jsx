import '@testing-library/jest-dom/vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({
  createClass: vi.fn(),
  getManagedClasses: vi.fn(),
  updateClass: vi.fn(),
  updateClassStatus: vi.fn(),
}));

vi.mock('../api/classApi', () => api);

import { ClassManagementPage } from './ClassManagementPage';

const initialClasses = [
  { _id: 'class-1', name: 'Grade 5', section: 'A', isActive: true },
  { _id: 'class-2', name: 'Grade 6', section: 'B', isActive: false },
];

afterEach(cleanup);

beforeEach(() => {
  vi.clearAllMocks();
  api.getManagedClasses.mockResolvedValue(initialClasses);
  api.createClass.mockImplementation(async (record) => ({
    _id: 'class-3',
    ...record,
    isActive: true,
  }));
  api.updateClass.mockImplementation(async (id, record) => ({
    ...initialClasses.find((item) => item._id === id),
    ...record,
  }));
  api.updateClassStatus.mockImplementation(async (id, isActive) => ({
    ...initialClasses.find((item) => item._id === id),
    isActive,
  }));
});

describe('ClassManagementPage', () => {
  it('loads active and inactive classes with their actions', async () => {
    render(<ClassManagementPage />);

    expect(screen.getByRole('status')).toHaveTextContent('Loading classes');
    expect(await screen.findByText('Grade 5')).toBeInTheDocument();
    expect(screen.getByText('Grade 6')).toBeInTheDocument();
    expect(screen.getByText('Active')).toBeInTheDocument();
    expect(screen.getByText('Inactive')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Deactivate' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Activate' })).toBeInTheDocument();
    expect(api.getManagedClasses).toHaveBeenCalledOnce();
  });

  it('creates classes with trimmed names and uppercase sections', async () => {
    render(<ClassManagementPage />);
    await screen.findByText('Grade 5');

    fireEvent.change(screen.getByLabelText('Class name'), {
      target: { value: '  Grade 7  ' },
    });
    fireEvent.change(screen.getByLabelText('Section'), {
      target: { value: '  c ' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Create class' }));

    await waitFor(() => {
      expect(api.createClass).toHaveBeenCalledWith({
        name: 'Grade 7',
        section: 'C',
      });
    });
    expect(await screen.findByText('Class created.')).toBeInTheDocument();
    expect(screen.getByText('Grade 7')).toBeInTheDocument();
  });

  it('edits a class and toggles its status', async () => {
    render(<ClassManagementPage />);
    await screen.findByText('Grade 5');

    fireEvent.click(screen.getAllByRole('button', { name: 'Edit' })[0]);
    fireEvent.change(screen.getByLabelText('Class name'), {
      target: { value: 'Grade 5A' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    await waitFor(() => {
      expect(api.updateClass).toHaveBeenCalledWith('class-1', {
        name: 'Grade 5A',
        section: 'A',
      });
    });
    expect(await screen.findByText('Class updated.')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Deactivate' }));
    await waitFor(() => {
      expect(api.updateClassStatus).toHaveBeenCalledWith('class-1', false);
    });
    expect(await screen.findByText('Class deactivated.')).toBeInTheDocument();
  });

  it('explains duplicate class conflicts', async () => {
    api.createClass.mockRejectedValueOnce({
      response: { status: 409, data: { message: 'Conflict' } },
    });
    render(<ClassManagementPage />);
    await screen.findByText('Grade 5');

    fireEvent.change(screen.getByLabelText('Class name'), {
      target: { value: 'Grade 5' },
    });
    fireEvent.change(screen.getByLabelText('Section'), {
      target: { value: 'A' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Create class' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'already exists. Reactivate the existing class'
    );
  });

  it('prevents repeated submissions while a request is pending', async () => {
    let finishCreate;
    api.createClass.mockReturnValueOnce(
      new Promise((resolve) => {
        finishCreate = resolve;
      })
    );
    render(<ClassManagementPage />);
    await screen.findByText('Grade 5');

    fireEvent.change(screen.getByLabelText('Class name'), {
      target: { value: 'Grade 7' },
    });
    fireEvent.change(screen.getByLabelText('Section'), {
      target: { value: 'C' },
    });

    const form = screen.getByRole('button', { name: 'Create class' }).closest('form');
    fireEvent.submit(form);
    fireEvent.submit(form);

    expect(api.createClass).toHaveBeenCalledOnce();
    expect(screen.getByRole('button', { name: 'Saving...' })).toBeDisabled();

    finishCreate({ _id: 'class-3', name: 'Grade 7', section: 'C', isActive: true });
    expect(await screen.findByText('Class created.')).toBeInTheDocument();
  });

  it('shows loading errors and an empty state', async () => {
    api.getManagedClasses.mockRejectedValueOnce(new Error('Network unavailable'));
    const { unmount } = render(<ClassManagementPage />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Unable to load classes.');
    unmount();

    api.getManagedClasses.mockResolvedValueOnce([]);
    render(<ClassManagementPage />);
    expect(await screen.findByText(/No classes yet/)).toBeInTheDocument();
  });
});
