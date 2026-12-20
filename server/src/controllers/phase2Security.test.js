const test = require('node:test');
const assert = require('node:assert/strict');
const Attendance = require('../models/Attendance');
const Class = require('../models/Class');
const ParentChild = require('../models/ParentChild');
const Student = require('../models/Student');
const User = require('../models/User');
const School = require('../models/School');
const SchoolApplication = require('../models/SchoolApplication');
const { ROLES, hasRole, normalizeRole } = require('../constants/roles');
const { syncAttendance } = require('./attendanceController');
const { createParent, getChildAttendanceHistory, linkParentChild, setParentStatus, unlinkParentChild } = require('./parentController');
const { decideSchoolApproval } = require('./superAdminController');
const { authorizeRoles } = require('../middleware/authorizeRoles');

function recorder() {
  return { code: null, body: null, status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; } };
}

async function withStubs(entries, run) {
  const originals = entries.map(([object, key]) => [object, key, Object.getOwnPropertyDescriptor(object, key)]);
  entries.forEach(([object, key, value]) => Object.defineProperty(object, key, { configurable: true, writable: true, value }));
  try { await run(); }
  finally {
    for (const [object, key, descriptor] of originals.reverse()) {
      if (descriptor) Object.defineProperty(object, key, descriptor);
      else delete object[key];
    }
  }
}

test('ADMIN and SCHOOL_ADMIN resolve to one school-admin permission level', () => {
  assert.equal(normalizeRole(ROLES.ADMIN), ROLES.SCHOOL_ADMIN);
  assert.equal(hasRole(ROLES.ADMIN, ROLES.SCHOOL_ADMIN), true);
  assert.equal(hasRole(ROLES.SCHOOL_ADMIN, ROLES.ADMIN), true);
  assert.equal(hasRole(ROLES.PARENT, ROLES.SCHOOL_ADMIN), false);
});

test('School Admin is denied attendance submission before any write query', async () => {
  let writes = 0;
  const res = recorder();
  await withStubs([[Attendance, 'findOne', () => { writes += 1; }], [Attendance, 'create', () => { writes += 1; }]], async () => {
    await syncAttendance({ user: { id: 'admin', role: 'ADMIN', schoolId: 'aaaaaaaaaaaaaaaaaaaaaaaa' }, body: { records: [{ clientRecordId: 'r' }] } }, res, (error) => { throw error; });
  });
  assert.equal(res.code, 403);
  assert.equal(writes, 0);
});

test('Super Admin is denied attendance submission before any write query', async () => {
  let writes = 0;
  const res = recorder();
  await withStubs([[Attendance, 'findOne', () => { writes += 1; }], [Attendance, 'create', () => { writes += 1; }]], async () => {
    await syncAttendance({ user: { id: 'platform-admin', role: ROLES.SUPER_ADMIN }, body: { records: [{ clientRecordId: 'r' }] } }, res, (error) => { throw error; });
  });
  assert.equal(res.code, 403);
  assert.equal(writes, 0);
});

test('Parent attendance history verifies an active relationship before reading student or attendance data', async () => {
  let studentReads = 0;
  let attendanceReads = 0;
  const res = recorder();
  await withStubs([
    [ParentChild, 'findOne', () => ({ select() { return this; }, lean: async () => null })],
    [Student, 'findOne', () => { studentReads += 1; }],
    [Attendance, 'find', () => { attendanceReads += 1; }],
  ], async () => {
    await getChildAttendanceHistory({ user: { id: 'parent', schoolId: 'aaaaaaaaaaaaaaaaaaaaaaaa' }, params: { studentId: 'bbbbbbbbbbbbbbbbbbbbbbbb' }, query: {} }, res, (error) => { throw error; });
  });
  assert.equal(res.code, 404);
  assert.equal(studentReads, 0);
  assert.equal(attendanceReads, 0);
});

test('Parent can read attendance only after a matching active child link is found', async () => {
  const schoolId = 'aaaaaaaaaaaaaaaaaaaaaaaa';
  const parentId = 'bbbbbbbbbbbbbbbbbbbbbbbb';
  const studentId = 'cccccccccccccccccccccccc';
  const student = { _id: studentId, name: 'Linked child', rollNumber: '8', classId: { _id: 'dddddddddddddddddddddddd', name: 'Grade 2', section: 'A' } };
  let linkFilter;
  let attendanceFilter;
  await withStubs([
    [ParentChild, 'findOne', (filter) => { linkFilter = filter; return { select() { return this; }, lean: async () => ({ _id: 'eeeeeeeeeeeeeeeeeeeeeeee' }) }; }],
    [Student, 'findOne', (filter) => ({
      select() { return this; },
      populate() { return this; },
      lean: async () => { assert.equal(filter.schoolId, schoolId); return student; },
    })],
    [Attendance, 'find', (filter) => {
      attendanceFilter = filter;
      return { sort() { return this; }, limit() { return this; }, select() { return this; }, lean: async () => [{ date: new Date('2026-12-01T00:00:00.000Z'), status: 'PRESENT' }] };
    }],
  ], async () => {
    const res = recorder();
    await getChildAttendanceHistory({ user: { id: parentId, schoolId }, params: { studentId }, query: {} }, res, (error) => { throw error; });
    assert.equal(res.code, 200);
    assert.equal(res.body.child.id, studentId);
    assert.equal(res.body.records[0].status, 'PRESENT');
  });
  assert.equal(linkFilter.parentId, parentId);
  assert.equal(linkFilter.studentId, studentId);
  assert.equal(linkFilter.schoolId, schoolId);
  assert.deepEqual(attendanceFilter, { schoolId, studentId });
});

test('a parent from another school cannot be linked by a school administrator', async () => {
  let linkWrites = 0;
  let parentFilter;
  let studentFilter;
  const schoolId = 'aaaaaaaaaaaaaaaaaaaaaaaa';
  await withStubs([
    [User, 'findOne', (filter) => { parentFilter = filter; return { select() { return this; }, lean: async () => null }; }],
    [Student, 'findOne', (filter) => { studentFilter = filter; return { select() { return this; }, lean: async () => ({ _id: filter._id, classId: 'dddddddddddddddddddddddd' }) }; }],
    [Class, 'findOne', () => ({ select() { return this; }, lean: async () => ({ _id: 'dddddddddddddddddddddddd' }) })],
    [ParentChild, 'findOne', () => ({ select() { return this; }, lean: async () => null })],
    [ParentChild, 'create', () => { linkWrites += 1; }],
  ], async () => {
    const res = recorder();
    await linkParentChild({
      params: { parentId: 'bbbbbbbbbbbbbbbbbbbbbbbb' },
      body: { studentId: 'cccccccccccccccccccccccc' },
      user: { id: 'admin', schoolId },
    }, res, (error) => { throw error; });
    assert.equal(res.code, 404);
  });
  assert.equal(parentFilter.schoolId, schoolId);
  assert.equal(studentFilter.schoolId, schoolId);
  assert.equal(linkWrites, 0);
});

test('school approval is pending-only and records the authenticated actor and decision', async () => {
  const schoolId = 'cccccccccccccccccccccccc';
  let receivedFilter;
  let receivedUpdate;
  const school = { _id: { toString: () => schoolId }, name: 'Example', schoolCode: 'EXAMPLE', approvalStatus: 'APPROVED', approvalHistory: [] };
  await withStubs([[SchoolApplication, 'findOne', () => ({ select() { return this; }, lean: async () => null })], [School, 'findOneAndUpdate', (filter, update) => {
    receivedFilter = filter;
    receivedUpdate = update;
    return { select() { return this; }, lean: async () => school };
  }]], async () => {
    const res = recorder();
    await decideSchoolApproval({ params: { schoolId }, body: { decision: 'APPROVED' }, user: { id: 'super-admin-id' } }, res, (error) => { throw error; });
    assert.equal(res.code, 200);
  });
  assert.deepEqual(receivedFilter, { _id: schoolId, approvalStatus: 'PENDING' });
  assert.equal(receivedUpdate.$set.approvedBy, 'super-admin-id');
  assert.equal(receivedUpdate.$push.approvalHistory.decision, 'APPROVED');
  assert.equal(receivedUpdate.$push.approvalHistory.actedBy, 'super-admin-id');
});

test('school rejection requires a reason and does not issue an update without it', async () => {
  let writes = 0;
  const res = recorder();
  await withStubs([[SchoolApplication, 'findOne', () => ({ select() { return this; }, lean: async () => null })], [School, 'findOneAndUpdate', () => { writes += 1; }]], async () => {
    await decideSchoolApproval({ params: { schoolId: 'cccccccccccccccccccccccc' }, body: { decision: 'REJECTED' }, user: { id: 'super-admin-id' } }, res, (error) => { throw error; });
  });
  assert.equal(res.code, 400);
  assert.equal(writes, 0);
});

test('school approval rejects already-decided schools with 409 and no successful response', async () => {
  const res = recorder();
  await withStubs([[SchoolApplication, 'findOne', () => ({ select() { return this; }, lean: async () => null })], [School, 'findOneAndUpdate', () => ({ select() { return this; }, lean: async () => null })]], async () => {
    await decideSchoolApproval({ params: { schoolId: 'cccccccccccccccccccccccc' }, body: { decision: 'APPROVED' }, user: { id: 'super-admin-id' } }, res, (error) => { throw error; });
  });
  assert.equal(res.code, 409);
  assert.equal(res.body.status, 'error');
});

test('school rejection records the authenticated actor, decision time, and reason', async () => {
  const schoolId = 'cccccccccccccccccccccccc';
  let update;
  const actedAt = Date.now;
  Date.now = () => 123456789;
  try {
    await withStubs([[SchoolApplication, 'findOne', () => ({ select() { return this; }, lean: async () => null })], [School, 'findOneAndUpdate', (_filter, next) => {
      update = next;
      return { select() { return this; }, lean: async () => ({ _id: { toString: () => schoolId }, name: 'Example', schoolCode: 'EXAMPLE', approvalStatus: 'REJECTED', approvalHistory: [] }) };
    }]], async () => {
      const res = recorder();
      await decideSchoolApproval({ params: { schoolId }, body: { decision: 'REJECTED', reason: '  Missing documents  ' }, user: { id: 'super-admin-id' } }, res, (error) => { throw error; });
      assert.equal(res.code, 200);
    });
  } finally { Date.now = actedAt; }
  assert.equal(update.$set.rejectedBy, 'super-admin-id');
  assert.equal(update.$set.rejectionReason, 'Missing documents');
  assert.equal(update.$push.approvalHistory.decision, 'REJECTED');
  assert.equal(update.$push.approvalHistory.reason, 'Missing documents');
  assert.equal(update.$push.approvalHistory.actedBy, 'super-admin-id');
  assert.ok(update.$push.approvalHistory.actedAt instanceof Date);
});

test('rejected decisions and reverse transitions conflict once a school is no longer pending', async () => {
  for (const decision of ['APPROVED', 'REJECTED']) {
    let writes = 0;
    const res = recorder();
    await withStubs([[SchoolApplication, 'findOne', () => ({ select() { return this; }, lean: async () => null })], [School, 'findOneAndUpdate', () => { writes += 1; return { select() { return this; }, lean: async () => null }; }]], async () => {
      await decideSchoolApproval({ params: { schoolId: 'cccccccccccccccccccccccc' }, body: { decision, ...(decision === 'REJECTED' ? { reason: 'Duplicate' } : {}) }, user: { id: 'super-admin-id' } }, res, (error) => { throw error; });
    });
    assert.equal(res.code, 409, `${decision} must conflict for an already decided state`);
    assert.equal(writes, 1);
  }
});

test('concurrent school approval decisions allow only one pending-state transition', async () => {
  const schoolId = 'cccccccccccccccccccccccc';
  let state = 'PENDING';
  const approvals = [];
  const fakeUpdate = (filter, update) => ({
    select() { return this; },
    lean: async () => {
      await Promise.resolve();
      if (state !== filter.approvalStatus) return null;
      state = update.$set.approvalStatus;
      approvals.push(update.$push.approvalHistory);
      return { _id: { toString: () => schoolId }, name: 'Example', schoolCode: 'EXAMPLE', approvalStatus: state, approvalHistory: approvals };
    },
  });
  const responses = [recorder(), recorder()];
  await withStubs([[SchoolApplication, 'findOne', () => ({ select() { return this; }, lean: async () => null })], [School, 'findOneAndUpdate', fakeUpdate]], async () => {
    await Promise.all([
      decideSchoolApproval({ params: { schoolId }, body: { decision: 'APPROVED' }, user: { id: 'admin-a' } }, responses[0], (error) => { throw error; }),
      decideSchoolApproval({ params: { schoolId }, body: { decision: 'REJECTED', reason: 'Incomplete' }, user: { id: 'admin-b' } }, responses[1], (error) => { throw error; }),
    ]);
  });
  assert.deepEqual(responses.map((response) => response.code).sort(), [200, 409]);
  assert.equal(approvals.length, 1);
  assert.equal(state === 'APPROVED' || state === 'REJECTED', true);
});

test('only Super Admin passes the school approval role guard', () => {
  const guard = authorizeRoles(ROLES.SUPER_ADMIN);
  for (const role of [ROLES.ADMIN, ROLES.SCHOOL_ADMIN, ROLES.TEACHER, ROLES.PARENT]) {
    const res = recorder();
    let called = false;
    guard({ user: { role } }, res, () => { called = true; });
    assert.equal(res.code, 403, `${role} must be denied`);
    assert.equal(called, false);
  }
  let called = false;
  guard({ user: { role: ROLES.SUPER_ADMIN } }, recorder(), () => { called = true; });
  assert.equal(called, true);
});

test('parents are denied school administration write permissions', () => {
  const guard = authorizeRoles(ROLES.SCHOOL_ADMIN);
  const res = recorder();
  let called = false;
  guard({ user: { role: ROLES.PARENT } }, res, () => { called = true; });
  assert.equal(res.code, 403);
  assert.equal(called, false);
});

test('School Admin can deactivate and reactivate a same-school parent with atomic token invalidation', async () => {
  const parentId = 'eeeeeeeeeeeeeeeeeeeeeeee';
  const schoolId = 'aaaaaaaaaaaaaaaaaaaaaaaa';
  const parent = { _id: { toString: () => parentId }, name: 'Parent', role: ROLES.PARENT, schoolId: { toString: () => schoolId }, isActive: true, tokenVersion: 3 };
  const updates = [];
  const originalUpdate = User.findOneAndUpdate;
  const originalFindOne = User.findOne;
  User.findOneAndUpdate = (filter, update) => ({
    select() { return this; },
    lean: async () => {
      updates.push({ filter, update });
      if (parent._id.toString() !== filter._id || parent.role !== filter.role || parent.schoolId.toString() !== filter.schoolId || parent.isActive !== filter.isActive) return null;
      parent.isActive = update.$set.isActive;
      parent.tokenVersion += update.$inc.tokenVersion;
      return { ...parent };
    },
  });
  User.findOne = (filter) => ({ select() { return this; }, lean: async () => parent._id.toString() === filter._id && parent.schoolId.toString() === filter.schoolId ? { ...parent } : null });
  try {
    for (const isActive of [false, true]) {
      const res = recorder();
      await setParentStatus({ params: { parentId }, body: { isActive }, user: { id: 'admin-id', schoolId } }, res, (error) => { throw error; });
      assert.equal(res.code, 200);
      assert.equal(res.body.parent.isActive, isActive);
    }
  } finally {
    User.findOneAndUpdate = originalUpdate;
    User.findOne = originalFindOne;
  }
  assert.equal(parent.tokenVersion, 5);
  assert.equal(updates.length, 2);
  for (const { filter, update } of updates) {
    assert.equal(filter.schoolId, schoolId);
    assert.equal(filter.role, ROLES.PARENT);
    assert.deepEqual(update.$inc, { tokenVersion: 1 });
  }
});

test('ParentChild schema declares a unique partial active-student index and lookup index', () => {
  const indexes = ParentChild.schema.indexes();
  assert.ok(indexes.some(([fields, options]) =>
    fields.studentId === 1 && options.unique === true && options.partialFilterExpression?.isActive === true
  ));
  assert.ok(indexes.some(([fields]) => fields.parentId === 1 && fields.schoolId === 1 && fields.isActive === 1));
});

test('School Admin parent creation forces password change and scopes account to the authenticated school', async () => {
  const schoolId = 'aaaaaaaaaaaaaaaaaaaaaaaa';
  let created;
  const parentId = 'ffffffffffffffffffffffff';
  await withStubs([
    [User, 'findOne', () => ({ select() { return this; }, lean: async () => null })],
    [User, 'create', async (fields) => { created = fields; return { ...fields, _id: { toString: () => parentId } }; }],
  ], async () => {
    const res = recorder();
    await createParent({ body: { name: '  Parent One ', email: 'PARENT@example.com' }, user: { schoolId } }, res, (error) => { throw error; });
    assert.equal(res.code, 201);
    assert.equal(res.body.parent.role, ROLES.PARENT);
    assert.equal(res.body.parent.mustChangePassword, true);
    assert.equal(typeof res.body.temporaryPassword, 'string');
  });
  assert.equal(created.schoolId, schoolId);
  assert.equal(created.email, 'parent@example.com');
  assert.equal(created.isActive, true);
  assert.equal(created.mustChangePassword, true);
});

test('Parent may link multiple children and an inactive link can be safely relinked', async () => {
  const schoolId = 'aaaaaaaaaaaaaaaaaaaaaaaa';
  const parentId = 'bbbbbbbbbbbbbbbbbbbbbbbb';
  const classId = 'dddddddddddddddddddddddd';
  const studentIds = ['cccccccccccccccccccccccc', 'eeeeeeeeeeeeeeeeeeeeeeee'];
  const links = [];
  await withStubs([
    [User, 'findOne', () => ({ select() { return this; }, lean: async () => ({ _id: parentId }) })],
    [Student, 'findOne', (filter) => ({ select() { return this; }, lean: async () => ({ _id: filter._id, classId }) })],
    [Class, 'findOne', () => ({ select() { return this; }, lean: async () => ({ _id: classId }) })],
    [ParentChild, 'findOne', (filter) => ({ select() { return this; }, lean: async () => links.find((item) => item.studentId === filter.studentId && item.isActive) || null })],
    [ParentChild, 'create', async (item) => { links.push({ ...item }); return item; }],
    [ParentChild, 'findOneAndUpdate', (filter, update) => ({ select() { return this; }, lean: async () => {
      const link = links.find((item) => item.parentId === filter.parentId && item.studentId === filter.studentId && item.isActive);
      if (!link) return null;
      Object.assign(link, update.$set);
      return { _id: 'link-id' };
    } })],
  ], async () => {
    for (const studentId of studentIds) {
      const res = recorder();
      await linkParentChild({ params: { parentId }, body: { studentId }, user: { id: 'school-admin', schoolId } }, res, (error) => { throw error; });
      assert.equal(res.code, 201);
    }
    assert.equal(links.filter((link) => link.isActive).length, 2);
    let unlinkRes = recorder();
    await unlinkParentChild({ params: { parentId, studentId: studentIds[0] }, user: { id: 'school-admin', schoolId } }, unlinkRes, (error) => { throw error; });
    assert.equal(unlinkRes.code, 200);
    const relinkRes = recorder();
    await linkParentChild({ params: { parentId }, body: { studentId: studentIds[0] }, user: { id: 'school-admin', schoolId } }, relinkRes, (error) => { throw error; });
    assert.equal(relinkRes.code, 201);
    assert.equal(links.filter((link) => link.studentId === studentIds[0] && link.isActive).length, 1);
  });
});

test('concurrent attempts to link the same student return one success and one safe conflict (mocked index race)', async () => {
  const schoolId = 'aaaaaaaaaaaaaaaaaaaaaaaa';
  const parentId = 'bbbbbbbbbbbbbbbbbbbbbbbb';
  const studentId = 'cccccccccccccccccccccccc';
  let activeLink = false;
  const create = async () => {
    await Promise.resolve();
    if (activeLink) { const error = new Error('duplicate key'); error.code = 11000; throw error; }
    activeLink = true;
  };
  const stubs = [
    [User, 'findOne', () => ({ select() { return this; }, lean: async () => ({ _id: parentId }) })],
    [Student, 'findOne', () => ({ select() { return this; }, lean: async () => ({ _id: studentId, classId: 'dddddddddddddddddddddddd' }) })],
    [Class, 'findOne', () => ({ select() { return this; }, lean: async () => ({ _id: 'dddddddddddddddddddddddd' }) })],
    [ParentChild, 'findOne', () => ({ select() { return this; }, lean: async () => null })],
    [ParentChild, 'create', create],
  ];
  await withStubs(stubs, async () => {
    const responses = [recorder(), recorder()];
    await Promise.all(responses.map((res) => linkParentChild({ params: { parentId }, body: { studentId }, user: { id: 'admin', schoolId } }, res, (error) => { throw error; })));
    assert.deepEqual(responses.map((res) => res.code).sort(), [201, 409]);
    assert.equal(responses.find((res) => res.code === 409).body.status, 'error');
  });
});
