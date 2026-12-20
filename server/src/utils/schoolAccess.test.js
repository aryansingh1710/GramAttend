const test = require('node:test');
const assert = require('node:assert/strict');
const School = require('../models/School');
const { hasApprovedSchoolAccess } = require('./schoolAccess');

test('school access allows approved and legacy schools but blocks pending, rejected, and missing schools', async () => {
  const original = School.findById;
  const schoolId = 'aaaaaaaaaaaaaaaaaaaaaaaa';
  try {
    let record = { approvalStatus: 'APPROVED' };
    School.findById = (id) => ({ select() { return this; }, lean: async () => id === schoolId ? record : null });
    assert.equal(await hasApprovedSchoolAccess({ role: 'TEACHER', schoolId }), true);
    record = { approvalStatus: 'PENDING' };
    assert.equal(await hasApprovedSchoolAccess({ role: 'ADMIN', schoolId }), false);
    record = { approvalStatus: 'REJECTED' };
    assert.equal(await hasApprovedSchoolAccess({ role: 'PARENT', schoolId }), false);
    record = {};
    assert.equal(await hasApprovedSchoolAccess({ role: 'TEACHER', schoolId }), true);
    assert.equal(await hasApprovedSchoolAccess({ role: 'TEACHER', schoolId: 'bbbbbbbbbbbbbbbbbbbbbbbb' }), false);
    assert.equal(await hasApprovedSchoolAccess({ role: 'SUPER_ADMIN' }), true);
  } finally {
    School.findById = original;
  }
});
