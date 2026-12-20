const ROLES = Object.freeze({
  SUPER_ADMIN: 'SUPER_ADMIN',
  SCHOOL_ADMIN: 'SCHOOL_ADMIN',
  ADMIN: 'ADMIN',
  TEACHER: 'TEACHER',
  PARENT: 'PARENT',
});

function normalizeRole(role) {
  return role === ROLES.ADMIN ? ROLES.SCHOOL_ADMIN : role;
}

function hasRole(actualRole, ...allowedRoles) {
  const normalizedActual = normalizeRole(actualRole);
  return allowedRoles.some((role) => normalizeRole(role) === normalizedActual);
}

module.exports = { ROLES, normalizeRole, hasRole };
