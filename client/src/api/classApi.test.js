import { beforeEach, describe, expect, it, vi } from 'vitest';
import apiClient from './axios';
import {
  createClass,
  getManagedClasses,
  updateClass,
  updateClassStatus,
} from './classApi';

vi.mock('./axios', () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(),
    patch: vi.fn(),
  },
}));

describe('classApi', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('uses the Class Management endpoints and returns response data', async () => {
    const records = [{ _id: 'class-1', name: 'Grade 5', section: 'A', isActive: true }];
    const created = { ...records[0], _id: 'class-2' };
    const updated = { ...records[0], name: 'Grade 6' };
    const statusUpdated = { ...records[0], isActive: false };
    apiClient.get.mockResolvedValueOnce({ data: { classes: records } });
    apiClient.post.mockResolvedValueOnce({ data: { class: created } });
    apiClient.patch
      .mockResolvedValueOnce({ data: { class: updated } })
      .mockResolvedValueOnce({ data: { class: statusUpdated } });

    await expect(getManagedClasses()).resolves.toEqual(records);
    await expect(createClass({ name: 'Grade 5', section: 'A' })).resolves.toEqual(created);
    await expect(updateClass('class 1', { name: 'Grade 6' })).resolves.toEqual(updated);
    await expect(updateClassStatus('class-1', false)).resolves.toEqual(statusUpdated);

    expect(apiClient.get).toHaveBeenCalledWith('/classes/manage');
    expect(apiClient.post).toHaveBeenCalledWith('/classes', {
      name: 'Grade 5',
      section: 'A',
    });
    expect(apiClient.patch).toHaveBeenNthCalledWith(
      1,
      '/classes/class%201',
      { name: 'Grade 6' }
    );
    expect(apiClient.patch).toHaveBeenNthCalledWith(
      2,
      '/classes/class-1/status',
      { isActive: false }
    );
  });

  it('rejects malformed class response envelopes', async () => {
    apiClient.get.mockResolvedValueOnce({ data: { classes: null } });
    apiClient.post.mockResolvedValueOnce({ data: {} });

    await expect(getManagedClasses()).rejects.toThrow(
      'Invalid class list response from server.'
    );
    await expect(createClass({ name: 'Grade 5', section: 'A' })).rejects.toThrow(
      'Invalid class response from server.'
    );
  });
});
