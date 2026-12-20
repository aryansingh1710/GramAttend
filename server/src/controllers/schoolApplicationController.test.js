const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const School = require('../models/School');
const User = require('../models/User');
const SchoolApplication = require('../models/SchoolApplication');
const ApplicantAuthorization = require('../models/ApplicantAuthorization');
const { activateInitialAdmin, approveSchoolApplication, getApplicationStatus, registerSchoolApplication, resubmitApplication } = require('./schoolApplicationController');
const EmailOutbox = require('../models/EmailOutbox');
const { hashPassword } = require('../utils/password');

function recorder() { return { code: null, body: null, status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; } }; }
async function withStubs(entries, run) {
  const previous = entries.map(([obj, key]) => [obj, key, Object.getOwnPropertyDescriptor(obj, key)]);
  entries.forEach(([obj, key, value]) => Object.defineProperty(obj, key, { configurable: true, writable: true, value }));
  try { await run(); } finally { for (const [obj, key, descriptor] of previous.reverse()) descriptor ? Object.defineProperty(obj, key, descriptor) : delete obj[key]; }
}
function fakeSession() { return { async withTransaction(callback) { await callback(); }, async endSession() {} }; }

const payload = {
  schoolName: 'Green Valley School', address: '12 Main Road', schoolContactEmail: 'school@example.org', schoolContactPhone: '+919876543210',
  adminName: 'Asha Admin', adminEmail: 'admin@example.org', adminPhone: '+919876543211',
};

test('public registration retries generated school-code collisions and creates one pending school and unactivated admin transactionally', async () => {
  let schoolAttempts = 0; let userRow; let applicationRow; let authorizationRow; let outboxRows; let sessionCalls = 0;
  const schoolId = new mongoose.Types.ObjectId(); const userId = new mongoose.Types.ObjectId();
  const previousImmediate = global.setImmediate; global.setImmediate = () => 0;
  try { await withStubs([
    [mongoose, 'startSession', async () => { sessionCalls += 1; return fakeSession(); }],
    [School, 'create', async (rows) => { schoolAttempts += 1; if (schoolAttempts === 1) { const error = new Error('duplicate'); error.code = 11000; error.keyPattern = { schoolCode: 1 }; throw error; } return [{ ...rows[0], _id: schoolId }]; }],
    [User, 'create', async (rows) => { userRow = rows[0]; return [{ ...rows[0], _id: userId }]; }],
    [SchoolApplication, 'create', async (rows) => { applicationRow = { ...rows[0], _id: new mongoose.Types.ObjectId() }; return [applicationRow]; }],
    [ApplicantAuthorization, 'create', async (rows) => { authorizationRow = rows[0]; return rows; }],
    [EmailOutbox, 'create', async (rows) => { outboxRows = rows; return rows; }],
  ], async () => {
    const res = recorder();
    await registerSchoolApplication({ body: payload }, res, (error) => { throw error; }, { encryptToken: () => ({ tokenCiphertext: 'encrypted', tokenIv: 'iv', tokenTag: 'tag' }) });
    assert.equal(res.code, 202);
    assert.deepEqual(res.body, {
      status: 'success',
      message: 'If these details are eligible, check the initial administrator email for next steps.',
    });
  }); } finally { global.setImmediate = previousImmediate; }
  assert.equal(schoolAttempts, 2);
  assert.equal(sessionCalls, 2);
  assert.match(userRow.password, /^\$2[aby]\$/);
  assert.equal(userRow.role, 'SCHOOL_ADMIN');
  assert.equal(userRow.schoolId, schoolId);
  assert.equal(userRow.isActivated, false);
  assert.equal(userRow.isActive, false);
  assert.equal(applicationRow.initialAdminId, userId);
  assert.equal(applicationRow.schoolId, schoolId);
  assert.equal(authorizationRow.applicationId, applicationRow._id);
  assert.equal(authorizationRow.initialAdminId, userId);
  assert.equal(authorizationRow.verificationTokenHash.length, 64);
  assert.equal(outboxRows[0].purpose, 'APPLICANT_VERIFICATION');
  assert.equal(outboxRows[0].tokenCiphertext, 'encrypted');
});

test('duplicate contacts and duplicate-key failures return the exact same public response without committed records', async () => {
  const expectedResponse = {
    status: 'success',
    message: 'If these details are eligible, check the initial administrator email for next steps.',
  };
  const cases = [
    { name: 'email', model: User, keyPattern: { email: 1 } },
    { name: 'phone', model: User, keyPattern: { phone: 1 } },
    { name: 'school contact', model: SchoolApplication, keyPattern: { schoolContactKey: 1 } },
    { name: 'duplicate key without key metadata', model: User, keyPattern: undefined },
  ];

  for (const scenario of cases) {
    let currentStage = null;
    const committed = [];
    const attempted = [];
    const session = {
      async withTransaction(callback) {
        currentStage = [];
        try {
          await callback();
          committed.push(...currentStage);
        } catch (error) {
          currentStage = null;
          throw error;
        }
        currentStage = null;
      },
      async endSession() {},
    };
    const duplicate = Object.assign(new Error('duplicate key'), { code: 11000 });
    if (scenario.keyPattern) duplicate.keyPattern = scenario.keyPattern;
    const schoolId = new mongoose.Types.ObjectId();
    const userId = new mongoose.Types.ObjectId();
    const applicationId = new mongoose.Types.ObjectId();
    const previousImmediate = global.setImmediate;
    global.setImmediate = () => 0;
    try {
      await withStubs([
        [mongoose, 'startSession', async () => session],
        [School, 'create', async (rows) => {
          attempted.push('school'); currentStage.push({ kind: 'school', row: rows[0] });
          return [{ ...rows[0], _id: schoolId }];
        }],
        [User, 'create', async (rows) => {
          if (scenario.model === User) throw duplicate;
          attempted.push('admin'); currentStage.push({ kind: 'admin', row: rows[0] });
          return [{ ...rows[0], _id: userId }];
        }],
        [SchoolApplication, 'create', async (rows) => {
          if (scenario.model === SchoolApplication) throw duplicate;
          attempted.push('application'); currentStage.push({ kind: 'application', row: rows[0] });
          return [{ ...rows[0], _id: applicationId }];
        }],
        [ApplicantAuthorization, 'create', async (rows) => {
          attempted.push('authorization'); currentStage.push({ kind: 'authorization', row: rows[0] });
          return rows;
        }],
        [EmailOutbox, 'create', async (rows) => {
          attempted.push('outbox'); currentStage.push({ kind: 'outbox', row: rows[0] });
          return rows;
        }],
      ], async () => {
        const res = recorder();
        await registerSchoolApplication({ body: payload }, res, (error) => { throw error; }, { encryptToken: () => ({ tokenCiphertext: 'encrypted', tokenIv: 'iv', tokenTag: 'tag' }) });
        assert.equal(res.code, 202, `${scenario.name} status`);
        assert.deepEqual(res.body, expectedResponse, `${scenario.name} body`);
      });
    } finally { global.setImmediate = previousImmediate; }
    assert.deepEqual(committed, [], `${scenario.name} transaction committed no records`);
    assert.equal(attempted.includes('authorization'), false, `${scenario.name} did not create applicant authorization`);
    assert.equal(attempted.includes('outbox'), false, `${scenario.name} did not create email outbox data`);
  }
});

test('invalid and protected registration payloads are rejected before opening a transaction', async () => {
  let sessions = 0;
  await withStubs([[mongoose, 'startSession', async () => { sessions += 1; return fakeSession(); }]], async () => {
    const res = recorder();
    await registerSchoolApplication({ body: { ...payload, approvalStatus: 'APPROVED' } }, res, (error) => { throw error; });
    assert.equal(res.code, 400);
  });
  assert.equal(sessions, 0);
});

test('application status reads private rejection details only for the session-bound application', async () => {
  const appId = new mongoose.Types.ObjectId(); const schoolId = new mongoose.Types.ObjectId(); const adminId = new mongoose.Types.ObjectId();
  const app = { _id: appId, referenceId: 'APP-7K9M2X', schoolId, initialAdminId: adminId };
  const admin = { _id: adminId, name: 'Asha', email: 'admin@example.org', phone: '+919876543211', isActive: true, isActivated: false };
  await withStubs([
    [SchoolApplication, 'findById', () => ({ lean: async () => app })],
    [User, 'findById', () => ({ select() { return this; }, lean: async () => admin })],
    [School, 'findById', () => ({ select() { return this; }, lean: async () => ({ name: 'Green Valley', address: '12 Road', contactEmail: 'school@example.org', contactPhone: '+919876543210', approvalStatus: 'REJECTED', rejectionReason: 'Provide current documents' }) })],
  ], async () => {
    const res = recorder();
    await getApplicationStatus({ applicant: { applicationId: appId, initialAdminId: adminId } }, res, (error) => { throw error; });
    assert.equal(res.code, 200);
    assert.equal(res.body.application.status, 'REJECTED');
    assert.equal(res.body.application.rejectionReason, 'Provide current documents');
    assert.equal(Object.hasOwn(res.body.application.editableApplication, 'adminEmail'), false);
    assert.equal(Object.hasOwn(res.body.application, 'initialAdminId'), false);
    assert.equal(Object.hasOwn(res.body.application, 'token'), false);
  });
});

test('application status refuses reference/email alone without an applicant session and does not query data', async () => {
  let queries = 0;
  await withStubs([[SchoolApplication, 'findById', () => { queries += 1; throw new Error('must not query'); }]], async () => {
    const res = recorder();
    await getApplicationStatus({ body: { referenceId: 'APP-7K9M2X', email: 'admin@example.org' } }, res, (error) => { throw error; });
    assert.equal(res.code, 401);
  });
  assert.equal(queries, 0);
});

test('resubmission loses safely to a concurrent application-state change', async () => {
  const app = { _id: new mongoose.Types.ObjectId(), referenceId: 'APP-7K9M2X', schoolId: new mongoose.Types.ObjectId(), initialAdminId: new mongoose.Types.ObjectId() };
  let adminWrites = 0;
  await withStubs([
    [mongoose, 'startSession', async () => fakeSession()],
    [SchoolApplication, 'findOne', () => ({ session() { return this; }, lean: async () => app })],
    [User, 'findOne', () => ({ select() { return this; }, session() { return this; }, lean: async () => ({ _id: app.initialAdminId, isActive: true, isActivated: false, email: 'admin@example.org' }) })],
    [School, 'findOneAndUpdate', async () => null],
    [User, 'updateOne', async () => { adminWrites += 1; return { matchedCount: 1 }; }],
  ], async () => {
    const res = recorder();
    await resubmitApplication({ applicant: { applicationId: app._id, initialAdminId: app.initialAdminId, referenceId: app.referenceId }, body: {
      schoolName: 'Green Valley', address: '12 Main Road',
      schoolContactEmail: 'school@example.org', schoolContactPhone: '+919876543210', adminName: 'Asha Admin', adminPhone: '+919876543211',
    } }, res, (error) => { throw error; });
    assert.equal(res.code, 409);
  });
  assert.equal(adminWrites, 0);
});

test('resubmission refuses reference/email alone without applicant authorization', async () => {
  let writes = 0;
  await withStubs([[School, 'findOneAndUpdate', () => { writes += 1; throw new Error('must not update'); }]], async () => {
    const res = recorder();
    await resubmitApplication({ body: { referenceId: 'APP-7K9M2X', email: 'admin@example.org', schoolName: 'Changed' } }, res, (error) => { throw error; });
    assert.equal(res.code, 401);
  });
  assert.equal(writes, 0);
});

test('activation is refused before school approval and does not consume the user token', async () => {
  const token = 'a'.repeat(48); const userId = new mongoose.Types.ObjectId();
  const password = await hashPassword('TemporaryDummy1!'); let writes = 0;
  await withStubs([
    [mongoose, 'startSession', async () => fakeSession()],
    [User, 'findOne', () => ({ select() { return this; }, session() { return this; }, then(resolve, reject) { return Promise.resolve({ _id: userId, schoolId: new mongoose.Types.ObjectId(), password }).then(resolve, reject); } })],
    [School, 'findOne', () => ({ session() { return this; }, lean: async () => null })],
    [User, 'updateOne', () => { writes += 1; return { modifiedCount: 1 }; }],
  ], async () => {
    const res = recorder();
    await activateInitialAdmin({ body: { token, password: 'NewStrong1!Password', confirmPassword: 'NewStrong1!Password' } }, res, (error) => { throw error; });
    assert.equal(res.code, 400);
  });
  assert.equal(writes, 0);
});

test('concurrent activation attempts consume a verified token once, hash password, increment version, and return no JWT', async () => {
  const token = 'b'.repeat(48); const userId = new mongoose.Types.ObjectId(); const schoolId = new mongoose.Types.ObjectId();
  const oldPassword = await hashPassword('DummyUnusable1!'); let capturedFilter; let capturedUpdate; let consumed = false;
  await withStubs([
      [mongoose, 'startSession', async () => fakeSession()],
      [User, 'findOne', () => ({ select() { return this; }, session() { return this; }, then(resolve, reject) { return Promise.resolve(consumed ? null : { _id: userId, schoolId, password: oldPassword, isActive: false, isActivated: false }).then(resolve, reject); } })],
      [School, 'findOne', () => ({ session() { return this; }, lean: async () => ({ _id: schoolId, approvalStatus: 'APPROVED' }) })],
      [User, 'updateOne', async (filter, update) => { await new Promise((resolve) => setTimeout(resolve, 2)); if (consumed) return { modifiedCount: 0 }; capturedFilter = filter; capturedUpdate = update; consumed = true; return { modifiedCount: 1 }; }],
      [EmailOutbox, 'updateMany', async () => ({ modifiedCount: 0 })],
      [SchoolApplication, 'findOne', () => ({ select() { return this; }, session() { return this; }, lean: async () => null })],
  ], async () => {
      const responses = [recorder(), recorder()];
      await Promise.all(responses.map((res) => activateInitialAdmin({ body: { token, password: 'NewStrong1!Password', confirmPassword: 'NewStrong1!Password' } }, res, (error) => { throw error; })));
      assert.deepEqual(responses.map((res) => res.code).sort(), [200, 400]);
      const success = responses.find((res) => res.code === 200);
      assert.equal(Object.hasOwn(success.body, 'token'), false);
  });
  assert.equal(capturedFilter.isActivated, false);
  assert.ok(capturedFilter.activationTokenExpiresAt.$gt instanceof Date);
  assert.deepEqual(capturedUpdate.$inc, { tokenVersion: 1 });
  assert.equal(capturedUpdate.$set.isActive, true);
  assert.equal(capturedUpdate.$set.isActivated, true);
  assert.notEqual(capturedUpdate.$set.password, oldPassword);
  assert.ok(capturedUpdate.$unset.activationTokenHash);
});

test('approval queues activation only after a pending application transition and never returns the token', async () => {
  const previousImmediate = global.setImmediate;
  global.setImmediate = () => 0;
  const appId = new mongoose.Types.ObjectId(); const schoolId = new mongoose.Types.ObjectId(); const userId = new mongoose.Types.ObjectId();
  const application = { _id: appId, schoolId, initialAdminId: userId, referenceId: 'APP-7K9M2X', activationGeneration: 0, activationDeliveryStatus: 'NOT_SENT', submissionHistory: [{ submittedAt: new Date(), school: {}, initialAdmin: {} }], reviewHistory: [], async save() {} };
  let updateFilter; let updateFields; let outboxRows;
  try {
    await withStubs([
      [mongoose, 'startSession', async () => fakeSession()],
      [SchoolApplication, 'findById', () => ({ session() { return this; }, then(resolve, reject) { return Promise.resolve(application).then(resolve, reject); } })],
      [School, 'findOneAndUpdate', (filter) => { updateFilter = filter; return Promise.resolve({ approvalStatus: 'APPROVED' }); }],
      [User, 'findById', () => ({ select() { return this; }, session() { return this; }, then(resolve, reject) { return Promise.resolve({ _id: userId, email: 'admin@example.org', isActive: true, isActivated: false }).then(resolve, reject); } })],
      [User, 'updateOne', (_filter, update) => { updateFields = update; return Promise.resolve({ modifiedCount: 1 }); }],
      [SchoolApplication, 'updateOne', async () => ({ modifiedCount: 1 })],
      [EmailOutbox, 'create', async (rows) => { outboxRows = rows; return rows; }],
    ], async () => {
      const res = recorder();
      await approveSchoolApplication({ params: { applicationId: appId.toString() }, body: { decision: 'APPROVED' }, user: { id: userId.toString() } }, res, (error) => { throw error; }, { encryptToken: () => ({ tokenCiphertext: 'encrypted-test-payload', tokenIv: 'test-iv', tokenTag: 'test-tag' }) });
      assert.equal(res.code, 200);
      assert.equal(res.body.application.activationDeliveryStatus, 'PENDING');
      assert.equal(Object.hasOwn(res.body, 'token'), false);
    });
  } finally {
    global.setImmediate = previousImmediate;
  }
  assert.deepEqual(updateFilter, { _id: schoolId, approvalStatus: 'PENDING' });
  assert.equal(application.reviewHistory[0].actorId, userId.toString());
  assert.equal(updateFields.$set.activationTokenHash.length, 64);
  assert.equal(outboxRows.length, 1);
  assert.equal(outboxRows[0].status, 'PENDING');
  assert.ok(outboxRows[0].tokenCiphertext);
  assert.equal(Object.hasOwn(outboxRows[0], 'token'), false);
});

test('approval accepts a new inactive and unactivated initial admin', async () => {
  const previousImmediate = global.setImmediate;
  global.setImmediate = () => 0;
  const appId = new mongoose.Types.ObjectId(); const schoolId = new mongoose.Types.ObjectId(); const userId = new mongoose.Types.ObjectId();
  const application = { _id: appId, schoolId, initialAdminId: userId, referenceId: 'APP-7K9M2X', activationGeneration: 0, activationDeliveryStatus: 'NOT_SENT', submissionHistory: [{ submittedAt: new Date(), school: {}, initialAdmin: {} }], reviewHistory: [], async save() {} };
  let activationFilter;
  try {
    await withStubs([
      [mongoose, 'startSession', async () => fakeSession()],
      [SchoolApplication, 'findById', () => ({ session() { return this; }, then(resolve, reject) { return Promise.resolve(application).then(resolve, reject); } })],
      [School, 'findOneAndUpdate', async () => ({ approvalStatus: 'APPROVED' })],
      [User, 'findById', () => ({ select() { return this; }, session() { return this; }, then(resolve, reject) { return Promise.resolve({ _id: userId, email: 'admin@example.org', isActive: false, isActivated: false }).then(resolve, reject); } })],
      [User, 'updateOne', async (filter) => { activationFilter = filter; return { modifiedCount: 1 }; }],
      [SchoolApplication, 'updateOne', async () => ({ modifiedCount: 1 })],
      [EmailOutbox, 'create', async (rows) => rows],
    ], async () => {
      const res = recorder();
      await approveSchoolApplication({ params: { applicationId: appId.toString() }, body: { decision: 'APPROVED' }, user: { id: userId.toString() } }, res, (error) => { throw error; }, { encryptToken: () => ({ tokenCiphertext: 'cipher', tokenIv: 'iv', tokenTag: 'tag' }) });
      assert.equal(res.code, 200);
    });
  } finally { global.setImmediate = previousImmediate; }
  assert.deepEqual(activationFilter, {
    _id: userId,
    isActive: { $in: [false, true] },
    isActivated: false,
  });
});

test('concurrent application approval and rejection allow only one pending-state decision', async () => {
  const previousImmediate = global.setImmediate;
  global.setImmediate = () => 0;
  const appId = new mongoose.Types.ObjectId(); const schoolId = new mongoose.Types.ObjectId(); const userId = new mongoose.Types.ObjectId();
  let state = 'PENDING'; let reviews = 0;
  const application = { _id: appId, schoolId, initialAdminId: userId, referenceId: 'APP-7K9M2X', activationGeneration: 0, activationDeliveryStatus: 'NOT_SENT', submissionHistory: [{ submittedAt: new Date(), school: {}, initialAdmin: {} }], reviewHistory: [], async save() { reviews += 1; } };
  try {
    await withStubs([
      [mongoose, 'startSession', async () => fakeSession()],
      [SchoolApplication, 'findById', () => ({ session() { return this; }, then(resolve, reject) { return Promise.resolve(application).then(resolve, reject); } })],
      [School, 'findOneAndUpdate', async (_filter, update) => { if (state !== 'PENDING') return null; state = update.$set.approvalStatus; return { approvalStatus: state }; }],
      [User, 'findById', () => ({ select() { return this; }, session() { return this; }, then(resolve, reject) { return Promise.resolve({ _id: userId, email: 'admin@example.org', isActive: true, isActivated: false }).then(resolve, reject); } })],
      [User, 'updateOne', async () => ({ modifiedCount: 1 })],
      [SchoolApplication, 'updateOne', async () => ({ modifiedCount: 1 })],
      [EmailOutbox, 'create', async (rows) => rows],
    ], async () => {
      const responses = [recorder(), recorder()];
      await Promise.all([
        approveSchoolApplication({ params: { applicationId: appId.toString() }, body: { decision: 'APPROVED' }, user: { id: userId.toString() } }, responses[0], (error) => { throw error; }, { encryptToken: () => ({ tokenCiphertext: 'cipher', tokenIv: 'iv', tokenTag: 'tag' }) }),
        approveSchoolApplication({ params: { applicationId: appId.toString() }, body: { decision: 'REJECTED', reason: 'Incomplete' }, user: { id: new mongoose.Types.ObjectId().toString() } }, responses[1], (error) => { throw error; }, { encryptToken: () => ({ tokenCiphertext: 'cipher', tokenIv: 'iv', tokenTag: 'tag' }) }),
      ]);
      assert.deepEqual(responses.map((response) => response.code).sort(), [200, 409]);
    });
  } finally { global.setImmediate = previousImmediate; }
  assert.equal(reviews, 1);
  assert.ok(state === 'APPROVED' || state === 'REJECTED');
});
