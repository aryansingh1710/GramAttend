import { describe, expect, it } from 'vitest';
import { hasRole, normalizeRole, ROLES } from './roles';

describe('role compatibility', () => {
  it('treats legacy ADMIN and SCHOOL_ADMIN as the same permission level', () => {
    expect(normalizeRole(ROLES.ADMIN)).toBe(ROLES.SCHOOL_ADMIN);
    expect(hasRole(ROLES.ADMIN, ROLES.SCHOOL_ADMIN)).toBe(true);
    expect(hasRole(ROLES.SCHOOL_ADMIN, ROLES.ADMIN)).toBe(true);
  });
  it('does not grant school administration to other roles', () => {
    expect(hasRole(ROLES.PARENT, ROLES.SCHOOL_ADMIN)).toBe(false);
    expect(hasRole(ROLES.TEACHER, ROLES.SCHOOL_ADMIN)).toBe(false);
  });
});
