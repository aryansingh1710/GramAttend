import { beforeEach, describe, expect, it, vi } from 'vitest';
import apiClient from './axios';
import {
  createStudent,
  getManagedStudents,
  updateStudent,
  updateStudentStatus,
} from './studentApi';

vi.mock('./axios', () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(),
    patch: vi.fn(),
  },
}));

describe('studentApi', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('uses the Student Management endpoints and sends only allowed fields', async () => {
    const records = [{
      _id: 'student-1',
      name: 'Ada',
      rollNumber: '12',
      classId: 'class-1',
      isActive: true,
    }];
    const created = { ...records[0], _id: 'student-2' };
    const updated = { ...records[0], name: 'Ada Lovelace' };
    const statusUpdated = { ...records[0], isActive: false };
    apiClient.get.mockResolvedValueOnce({ data: { students: records } });
    apiClient.post.mockResolvedValueOnce({ data: { student: created } });
    apiClient.patch
      .mockResolvedValueOnce({ data: { student: updated } })
      .mockResolvedValueOnce({ data: { student: statusUpdated } });

    await expect(getManagedStudents()).resolves.toEqual(records);
    await expect(createStudent({
      name: ' Ada ',
      rollNumber: ' 12 ',
      classId: ' class-1 ',
      schoolId: 'school-1',
      role: 'ADMIN',
    })).resolves.toEqual(created);
    await expect(updateStudent('student 1', {
      name: ' Ada Lovelace ',
      rollNumber: ' 12 ',
      classId: 'class-1',
      schoolId: 'school-2',
      role: 'TEACHER',
    })).resolves.toEqual(updated);
    await expect(updateStudentStatus('student-1', false)).resolves.toEqual(
      statusUpdated
    );

    expect(apiClient.get).toHaveBeenCalledWith('/students/manage');
    expect(apiClient.post).toHaveBeenCalledWith('/students', {
      name: 'Ada',
      rollNumber: '12',
      classId: 'class-1',
    });
    expect(apiClient.patch).toHaveBeenNthCalledWith(
      1,
      '/students/student%201',
      { name: 'Ada Lovelace', rollNumber: '12', classId: 'class-1' }
    );
    expect(apiClient.patch).toHaveBeenNthCalledWith(
      2,
      '/students/student-1/status',
      { isActive: false }
    );
  });

  it('rejects malformed student response envelopes', async () => {
    apiClient.get.mockResolvedValueOnce({ data: { students: null } });
    apiClient.post.mockResolvedValueOnce({ data: {} });

    await expect(getManagedStudents()).rejects.toThrow(
      'Invalid student list response from server.'
    );
    await expect(createStudent({
      name: 'Ada',
      rollNumber: '12',
      classId: 'class-1',
    })).rejects.toThrow('Invalid student response from server.');
  });
});
