import { beforeEach, describe, expect, it, vi } from 'vitest';

const { responseHandlers, eject } = vi.hoisted(() => ({ responseHandlers: [], eject: vi.fn() }));
vi.mock('axios', () => ({ default: { create: () => ({ interceptors: {
  request: { use: vi.fn() },
  response: { use: (success, failure) => { responseHandlers.push({ success, failure }); return 1; }, eject },
} }) } }));

import { registerUnauthorizedHandler } from './axios';

describe('applicant session 401 handling', () => {
  beforeEach(() => { responseHandlers.length = 0; vi.clearAllMocks(); });

  it('does not log out the normal GramAttend user for an expired applicant session', async () => {
    const onUnauthorized = vi.fn();
    registerUnauthorizedHandler(onUnauthorized);
    const failure = responseHandlers[0].failure;
    const error = { response: { status: 401 }, config: { url: '/school-applications/status', headers: { 'X-Applicant-Session': 'opaque-applicant-session' } } };
    await expect(failure(error)).rejects.toBe(error);
    expect(onUnauthorized).not.toHaveBeenCalled();
  });

  it('continues to handle ordinary protected-route 401 responses', async () => {
    const onUnauthorized = vi.fn();
    registerUnauthorizedHandler(onUnauthorized);
    const failure = responseHandlers[0].failure;
    const error = { response: { status: 401 }, config: { url: '/classes' } };
    await expect(failure(error)).rejects.toBe(error);
    expect(onUnauthorized).toHaveBeenCalledOnce();
  });
});
