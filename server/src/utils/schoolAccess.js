const School = require('../models/School');
const mongoose = require('mongoose');
const { normalizeRole, ROLES } = require('../constants/roles');

async function hasApprovedSchoolAccess(user) {
  if (normalizeRole(user?.role) === ROLES.SUPER_ADMIN) return true;
  if (!user?.schoolId || !mongoose.Types.ObjectId.isValid(user.schoolId)) return false;

  const school = await School.findById(user.schoolId)
    .select('approvalStatus')
    .lean();
  if (!school) return false;
  if (!Object.prototype.hasOwnProperty.call(school, 'approvalStatus')) return true;
  return school.approvalStatus === 'APPROVED';
}

module.exports = { hasApprovedSchoolAccess };
