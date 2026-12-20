const test = require('node:test');
const assert = require('node:assert/strict');
const { ROLES } = require('../constants/roles');
const { promoteAccount, promotionFilter, PromotionConflictError } = require('./superAdminPromotion');

function fakeUserModel(initial) {
  const state = { ...initial };
  const updates = [];
  return {
    state,
    updates,
    findOneAndUpdate(filter, update) {
      updates.push({ filter, update });
      const expected = filter.$or.some((branch) => {
        if (branch.tokenVersion && branch.tokenVersion.$exists === false) return state.tokenVersion === undefined;
        return branch.tokenVersion === state.tokenVersion;
      });
      const allowedRole = filter.role.$in.includes(state.role);
      if (state._id !== filter._id || state.isActive !== true || !allowedRole || !expected) {
        return { select() { return Promise.resolve(null); } };
      }
      state.role = update.$set.role;
      state.assignedClasses = update.$set.assignedClasses;
      delete state.schoolId;
      state.tokenVersion = state.tokenVersion === undefined ? update.$inc.tokenVersion : state.tokenVersion + update.$inc.tokenVersion;
      return { select() { return Promise.resolve({ ...state }); } };
    },
  };
}

test('promotion atomically increments a missing legacy tokenVersion from zero', async () => {
  const User = fakeUserModel({ _id: 'admin-1', role: ROLES.ADMIN, schoolId: 'school-1', assignedClasses: [], isActive: true });
  await promoteAccount(User, { ...User.state });
  assert.equal(User.state.tokenVersion, 1);
  assert.equal(User.state.role, ROLES.SUPER_ADMIN);
  assert.equal('schoolId' in User.state, false);
  assert.deepEqual(User.updates[0].update.$inc, { tokenVersion: 1 });
});

test('overlapping promotions using the same account snapshot cannot overwrite a newer version', async () => {
  const User = fakeUserModel({ _id: 'admin-2', role: ROLES.SCHOOL_ADMIN, schoolId: 'school-1', assignedClasses: [], isActive: true, tokenVersion: 4 });
  const staleSnapshot = { ...User.state };
  const results = await Promise.allSettled([
    promoteAccount(User, staleSnapshot),
    promoteAccount(User, staleSnapshot),
  ]);
  assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1);
  assert.equal(results.filter((result) => result.status === 'rejected' && result.reason instanceof PromotionConflictError).length, 1);
  assert.equal(User.state.tokenVersion, 5);
});

test('a stale promotion cannot restore a token version advanced by a concurrent logout', async () => {
  const User = fakeUserModel({ _id: 'admin-3', role: ROLES.ADMIN, schoolId: 'school-1', assignedClasses: [], isActive: true, tokenVersion: 6 });
  const staleSnapshot = { ...User.state };
  await promoteAccount(User, staleSnapshot);
  User.state.tokenVersion += 1; // Simulate an atomic logout after promotion.
  await assert.rejects(promoteAccount(User, staleSnapshot), PromotionConflictError);
  assert.equal(User.state.tokenVersion, 8);
});

test('promotion filter uses an expected-version condition and never sets tokenVersion directly', () => {
  const filter = promotionFilter({ _id: 'legacy-admin' }, 0);
  assert.deepEqual(filter.$or, [{ tokenVersion: 0 }, { tokenVersion: { $exists: false } }]);
});
