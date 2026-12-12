import { beforeEach, describe, expect, it, vi } from 'vitest';
import apiClient from './axios';
import { getAttendanceRoster, normalizeAttendanceRoster } from './rosterApi';

const cache = vi.hoisted(() => ({ save: vi.fn(), get: vi.fn() }));
vi.mock('../db/indexedDb', () => ({
  saveRoster: cache.save,
  getCachedRoster: cache.get,
}));

vi.mock('./axios', () => ({
  default: {
    get: vi.fn(),
  },
}));

describe('normalizeAttendanceRoster', () => {
  it('normalizes MongoDB _id and populated classId fields', () => {
    const roster = normalizeAttendanceRoster({
      classes: [
        { _id: 'class-object-id', name: 'Grade 5', section: 'A' },
      ],
      students: [
        {
          _id: 'student-object-id',
          classId: { _id: 'class-object-id' },
          name: 'Student name',
          rollNumber: '17',
        },
      ],
    });

    expect(roster.classes[0]).toMatchObject({
      id: 'class-object-id',
      name: 'Grade 5',
      section: 'A',
    });
    expect(roster.students[0]).toMatchObject({
      id: 'student-object-id',
      classId: 'class-object-id',
      name: 'Student name',
      rollNumber: '17',
    });
  });

  describe('getAttendanceRoster', () => {
    beforeEach(() => {
      vi.clearAllMocks();
    cache.save.mockResolvedValue({ cachedAt: '2026-12-10T00:00:00.000Z' });
    cache.get.mockResolvedValue(null);
    });

    it('combines and normalizes both API response envelopes', async () => {
      apiClient.get
        .mockResolvedValueOnce({
          data: {
            status: 'success',
            classes: [{ _id: 'class-1', name: 'Grade 5', section: 'A' }],
          },
        })
        .mockResolvedValueOnce({
          data: {
            status: 'success',
            students: [{
              _id: 'student-1',
              classId: { _id: 'class-1' },
              name: 'Student name',
              rollNumber: '17',
            }],
          },
        });

      await expect(getAttendanceRoster({ id: 'user-1', schoolId: 'school-1' })).resolves.toMatchObject({
        classes: [{
          _id: 'class-1',
          id: 'class-1',
          name: 'Grade 5',
          section: 'A',
        }],
        students: [{
          _id: 'student-1',
          id: 'student-1',
          classId: 'class-1',
          name: 'Student name',
          rollNumber: '17',
        }],
      });
      expect(apiClient.get).toHaveBeenNthCalledWith(1, '/classes');
      expect(apiClient.get).toHaveBeenNthCalledWith(2, '/students');
      expect(cache.save).toHaveBeenCalledWith('user-1', 'school-1', expect.any(Array), expect.any(Array));
    });

    it('rejects malformed response arrays and records with missing fields', async () => {
      apiClient.get
        .mockResolvedValueOnce({ data: { classes: {} } })
        .mockResolvedValueOnce({ data: { students: [] } });
      await expect(getAttendanceRoster({ id: 'user-1', schoolId: 'school-1' })).rejects.toThrow(
        /expected classes and students arrays/i
      );

      apiClient.get
        .mockResolvedValueOnce({
          data: { classes: [{ _id: 'class-1', name: 'Grade 5' }] },
        })
        .mockResolvedValueOnce({ data: { students: [] } });
      await expect(getAttendanceRoster({ id: 'user-1', schoolId: 'school-1' })).rejects.toThrow(
        /class at index 0 must have a valid id or _id, name, and section/i
      );

      apiClient.get
        .mockResolvedValueOnce({
          data: { classes: [{ _id: 'class-1', name: 'Grade 5', section: 'A' }] },
        })
        .mockResolvedValueOnce({
          data: {
            students: [{
              _id: 'student-1',
              classId: 'class-1',
              name: 'Student name',
            }],
          },
        });
      await expect(getAttendanceRoster({ id: 'user-1', schoolId: 'school-1' })).rejects.toThrow(
        /student at index 0 must have a valid id or _id, classId, name, and rollNumber/i
      );
    });

    it('propagates API and network errors', async () => {
      const apiError = new Error('Request failed');
      apiClient.get.mockRejectedValueOnce(apiError).mockResolvedValueOnce({
        data: { students: [] },
      });

      await expect(getAttendanceRoster({ id: 'user-1', schoolId: 'school-1' })).rejects.toThrow(/offline and no cached class roster/i);
    });

    it('uses a scoped cached roster only for network failures', async () => {
      const cached = { userId: 'user-1', schoolId: 'school-1', classes: [], students: [], cachedAt: 'yesterday' };
      cache.get.mockResolvedValueOnce(cached);
      apiClient.get.mockRejectedValueOnce(new Error('Network Error')).mockResolvedValueOnce({ data: {} });
      await expect(getAttendanceRoster({ id: 'user-1', schoolId: 'school-1' })).resolves.toMatchObject({ isCached: true, cachedAt: 'yesterday' });
      expect(cache.get).toHaveBeenCalledWith('user-1', 'school-1');

      cache.get.mockResolvedValueOnce(null);
      apiClient.get.mockRejectedValueOnce(new Error('Network Error')).mockResolvedValueOnce({ data: {} });
      await expect(getAttendanceRoster({ id: 'user-1', schoolId: 'school-1' })).rejects.toThrow(/offline and no cached class roster/i);
    });

    it.each([401, 403])('does not use cache after HTTP %s', async (status) => {
      const error = { response: { status } };
      apiClient.get.mockRejectedValueOnce(error).mockResolvedValueOnce({ data: {} });
      await expect(getAttendanceRoster({ id: 'user-1', schoolId: 'school-1' })).rejects.toBe(error);
      expect(cache.get).not.toHaveBeenCalled();
    });

    it('refreshes cached roster with the successful network response', async () => {
      apiClient.get
        .mockResolvedValueOnce({ data: { classes: [{ _id: 'c1', name: 'Grade 5', section: 'A' }] } })
        .mockResolvedValueOnce({ data: { students: [{ _id: 's1', name: 'Asha', rollNumber: '1', classId: 'c1' }] } });
      const roster = await getAttendanceRoster({ id: 'user-1', schoolId: 'school-1' });
      expect(roster.isCached).toBe(false);
      expect(cache.save).toHaveBeenCalledWith('user-1', 'school-1', roster.classes, roster.students);
    });
  });

  it('accepts existing id fields and rejects malformed roster records', () => {
    expect(normalizeAttendanceRoster({
      classes: [{ id: 'class-1', name: 'Grade 5', section: 'A' }],
      students: [{
        id: 'student-1',
        classId: 'class-1',
        name: 'Student name',
        rollNumber: '1',
      }],
    }).students[0].id).toBe('student-1');

    expect(() => normalizeAttendanceRoster({
      classes: [{ name: 'Missing id' }],
      students: [],
    })).toThrow(/class at index 0 must have a valid id/i);
  });
});
