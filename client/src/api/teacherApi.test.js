import { beforeEach, describe, expect, it, vi } from 'vitest';
import apiClient from './axios';
import { createTeacher, getManagedTeachers, updateTeacher } from './teacherApi';

vi.mock('./axios', () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(),
    patch: vi.fn(),
  },
}));

describe('teacherApi', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('loads the managed teacher list', async () => {
    const teachers = [{ _id: 'teacher-1', name: 'Ada', isActive: true }];
    apiClient.get.mockResolvedValueOnce({ data: { teachers } });

    await expect(getManagedTeachers()).resolves.toEqual(teachers);
    expect(apiClient.get).toHaveBeenCalledWith('/teachers/manage');
  });

  it('creates a teacher using only allowed, trimmed fields', async () => {
    const teacher = { _id: 'teacher-1', name: 'Ada' };
    apiClient.post.mockResolvedValueOnce({
      data: {
        status: 'success',
        teacher,
        temporaryPassword: 'one-time-password',
      },
    });

    await expect(
      createTeacher({
        name: ' Ada ',
        email: ' ada@example.com ',
        phone: ' 555 1234 ',
        assignedClasses: ['class-1'],
        role: 'ADMIN',
        schoolId: 'school-1',
      })
    ).resolves.toEqual({ teacher, temporaryPassword: 'one-time-password' });
    expect(apiClient.post).toHaveBeenCalledWith('/teachers', {
      name: 'Ada',
      email: 'ada@example.com',
      phone: '555 1234',
      assignedClasses: ['class-1'],
    });
  });

  it('omits blank optional contact fields', async () => {
    apiClient.post.mockResolvedValueOnce({
      data: {
        teacher: { _id: 'teacher-1', name: 'Ada' },
        temporaryPassword: 'one-time-password',
      },
    });

    await createTeacher({
      name: 'Ada',
      email: ' ',
      phone: '',
      assignedClasses: [],
    });

    expect(apiClient.post).toHaveBeenCalledWith('/teachers', {
      name: 'Ada',
      assignedClasses: [],
    });
  });

  it('rejects malformed response envelopes', async () => {
    apiClient.get.mockResolvedValueOnce({ data: { teachers: null } });
    apiClient.post.mockResolvedValueOnce({ data: { teacher: {} } });

    await expect(getManagedTeachers()).rejects.toThrow(
      'Invalid teacher list response from server.'
    );
    await expect(createTeacher({ name: 'Ada' })).rejects.toThrow(
      'Invalid teacher creation response from server.'
    );
  });

  it('preserves omitted and explicit null contacts and rejects empty strings', async () => {
    apiClient.patch.mockResolvedValue({ data: { teacher: { _id: 'teacher-1' } } });
    await updateTeacher('teacher-1', { name: 'Ada', phone: null });
    expect(apiClient.patch).toHaveBeenLastCalledWith('/teachers/teacher-1', { name: 'Ada', phone: null });
    await updateTeacher('teacher-1', { name: 'Ada', email: ' ada@example.com ' });
    expect(apiClient.patch).toHaveBeenLastCalledWith('/teachers/teacher-1', { name: 'Ada', email: 'ada@example.com' });
    await expect(updateTeacher('teacher-1', { email: ' ' })).rejects.toThrow(/empty strings are not allowed/);
    expect(apiClient.patch).toHaveBeenCalledTimes(2);
  });
});
