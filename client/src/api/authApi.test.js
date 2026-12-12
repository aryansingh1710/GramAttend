import { beforeEach, describe, expect, it, vi } from 'vitest';
import apiClient from './axios';
import { logoutUser } from './authApi';

vi.mock('./axios', () => ({ default: { post: vi.fn() } }));

describe('logoutUser', () => {
  beforeEach(() => vi.clearAllMocks());

  it('sends the captured token explicitly in the logout Authorization header', async () => {
    apiClient.post.mockResolvedValueOnce({ data: { status: 'success' } });

    await expect(logoutUser('captured-jwt')).resolves.toEqual({ status: 'success' });
    expect(apiClient.post).toHaveBeenCalledWith('/auth/logout', {}, {
      timeout: 10000,
      headers: { Authorization: 'Bearer captured-jwt' },
    });
  });

  it('does not send a logout request without a token', async () => {
    await expect(logoutUser('')).rejects.toThrow('A signed-in token is required');
    expect(apiClient.post).not.toHaveBeenCalled();
  });
});
