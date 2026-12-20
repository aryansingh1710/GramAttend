export const ROLES = Object.freeze({
  SUPER_ADMIN: 'SUPER_ADMIN', SCHOOL_ADMIN: 'SCHOOL_ADMIN', ADMIN: 'ADMIN',
  TEACHER: 'TEACHER', PARENT: 'PARENT',
});

export function normalizeRole(role) {
  return role === ROLES.ADMIN ? ROLES.SCHOOL_ADMIN : role;
}

export function hasRole(role, ...allowed) {
  const actual = normalizeRole(role);
  return allowed.some((item) => normalizeRole(item) === actual);
}
