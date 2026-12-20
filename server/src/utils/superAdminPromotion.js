const { ROLES } = require('../constants/roles');

class PromotionConflictError extends Error {
  constructor() {
    super('The account changed during promotion. Reload it and retry.');
    this.name = 'PromotionConflictError';
  }
}

function promotionFilter(account, expectedVersion) {
  return {
    _id: account._id,
    isActive: true,
    role: { $in: [ROLES.ADMIN, ROLES.SCHOOL_ADMIN, ROLES.SUPER_ADMIN] },
    $or: expectedVersion === 0
      ? [{ tokenVersion: 0 }, { tokenVersion: { $exists: false } }]
      : [{ tokenVersion: expectedVersion }],
  };
}

async function promoteAccount(UserModel, account) {
  if (!account || !account.isActive) {
    throw new Error('The account is missing or inactive.');
  }
  const expectedVersion = account.tokenVersion === undefined ? 0 : account.tokenVersion;
  if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 0 || expectedVersion >= Number.MAX_SAFE_INTEGER) {
    throw new Error('The account token version is invalid.');
  }

  const promoted = await UserModel.findOneAndUpdate(
    promotionFilter(account, expectedVersion),
    {
      $set: { role: ROLES.SUPER_ADMIN, assignedClasses: [] },
      $unset: { schoolId: 1 },
      $inc: { tokenVersion: 1 },
    },
    { new: true, runValidators: true }
  ).select('_id role schoolId tokenVersion');

  if (!promoted) throw new PromotionConflictError();
  return promoted;
}

module.exports = { PromotionConflictError, promoteAccount, promotionFilter };
