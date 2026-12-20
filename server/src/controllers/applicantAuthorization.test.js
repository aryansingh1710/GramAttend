const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const ApplicantAuthorization = require('../models/ApplicantAuthorization');
const EmailOutbox = require('../models/EmailOutbox');
const School = require('../models/School');
const SchoolApplication = require('../models/SchoolApplication');
const User = require('../models/User');
const { applicantAuthorization } = require('../middleware/applicantAuthorization');
const { protect } = require('../middleware/authMiddleware');
const { verifyApplicantEmail, resendApplicantVerification, resubmitApplication, revokeApplicantSession } = require('./schoolApplicationController');
const { generateApplicantSessionToken, generateApplicantVerificationToken, hashApplicantToken } = require('../utils/schoolApplication');

function recorder() { return { code: null, body: null, status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; } }; }
function chain(value) { return { select() { return this; }, session() { return this; }, lean: async () => value }; }
async function withStubs(entries, run) {
  const previous = entries.map(([obj, key]) => [obj, key, Object.getOwnPropertyDescriptor(obj, key)]);
  entries.forEach(([obj, key, value]) => Object.defineProperty(obj, key, { configurable: true, writable: true, value }));
  try { await run(); } finally { for (const [obj, key, descriptor] of previous.reverse()) descriptor ? Object.defineProperty(obj, key, descriptor) : delete obj[key]; }
}
function fakeSession() { return { async withTransaction(callback) { await callback(); }, async endSession() {} }; }

test('applicant session middleware requires an unexpired, unrevoked token bound to its application and initial admin', async () => {
  const raw = generateApplicantSessionToken(); const applicationId = new mongoose.Types.ObjectId(); const adminId = new mongoose.Types.ObjectId();
  let seenFilter; let nextCalled = false;
  await withStubs([
    [ApplicantAuthorization, 'findOne', (filter) => { seenFilter = filter; return chain({ _id: new mongoose.Types.ObjectId(), applicationId, initialAdminId: adminId }); }],
    [SchoolApplication, 'findById', () => chain({ _id: applicationId, referenceId: 'APP-7K9M2X', initialAdminId: adminId })],
    [User, 'findById', () => chain({ role: 'SCHOOL_ADMIN', isActive: false, isActivated: false })],
  ], async () => {
    const req = { get: () => raw };
    await applicantAuthorization(req, recorder(), () => { nextCalled = true; });
    assert.equal(nextCalled, true);
    assert.equal(req.applicant.applicationId, applicationId);
    assert.equal(req.applicant.initialAdminId, adminId);
    assert.equal(Object.hasOwn(req.applicant, 'token'), false);
  });
  assert.equal(seenFilter.sessionTokenHash, hashApplicantToken(raw));
  assert.ok(seenFilter.sessionExpiresAt.$gt instanceof Date);
  assert.deepEqual(seenFilter.sessionRevokedAt, { $exists: false });
});

test('legacy active but unactivated initial admin retains applicant-session access', async () => {
  const raw = generateApplicantSessionToken(); const applicationId = new mongoose.Types.ObjectId(); const adminId = new mongoose.Types.ObjectId();
  let nextCalled = false;
  await withStubs([
    [ApplicantAuthorization, 'findOne', () => chain({ _id: new mongoose.Types.ObjectId(), applicationId, initialAdminId: adminId })],
    [SchoolApplication, 'findById', () => chain({ _id: applicationId, referenceId: 'APP-7K9M2X', initialAdminId: adminId })],
    [User, 'findById', () => chain({ role: 'ADMIN', isActive: true, isActivated: false })],
  ], async () => {
    await applicantAuthorization({ get: () => raw }, recorder(), () => { nextCalled = true; });
  });
  assert.equal(nextCalled, true);
});

test('activated or non-admin accounts cannot continue applicant sessions', async () => {
  for (const user of [
    { role: 'SCHOOL_ADMIN', isActive: true, isActivated: true },
    { role: 'TEACHER', isActive: false, isActivated: false },
  ]) {
    const applicationId = new mongoose.Types.ObjectId(); const adminId = new mongoose.Types.ObjectId();
    await withStubs([
      [ApplicantAuthorization, 'findOne', () => chain({ _id: new mongoose.Types.ObjectId(), applicationId, initialAdminId: adminId })],
      [SchoolApplication, 'findById', () => chain({ _id: applicationId, referenceId: 'APP-7K9M2X', initialAdminId: adminId })],
      [User, 'findById', () => chain(user)],
    ], async () => {
      const res = recorder();
      await applicantAuthorization({ get: () => generateApplicantSessionToken() }, res, () => assert.fail('pending applicant state is required'));
      assert.equal(res.code, 401);
    });
  }
});

test('applicant authorization schema declares unique application and sparse unique token-hash indexes', () => {
  const indexes = ApplicantAuthorization.schema.indexes();
  assert.equal(indexes.some(([fields, options]) => fields.applicationId === 1 && options.unique === true), true);
  assert.equal(indexes.some(([fields, options]) => fields.verificationTokenHash === 1 && options.unique === true && options.sparse === true), true);
  assert.equal(indexes.some(([fields, options]) => fields.sessionTokenHash === 1 && options.unique === true && options.sparse === true), true);
});

test('expired or revoked applicant sessions are rejected before application data is read', async () => {
  let applicationReads = 0; let filter;
  await withStubs([
    [ApplicantAuthorization, 'findOne', (query) => { filter = query; return chain(null); }],
    [SchoolApplication, 'findById', () => { applicationReads += 1; return chain(null); }],
  ], async () => {
    const res = recorder();
    await applicantAuthorization({ get: () => generateApplicantSessionToken() }, res, () => assert.fail('next must not run'));
    assert.equal(res.code, 401);
  });
  assert.ok(filter.sessionExpiresAt.$gt instanceof Date);
  assert.deepEqual(filter.sessionRevokedAt, { $exists: false });
  assert.equal(applicationReads, 0);
});

test('applicant session header does not authenticate school administration APIs', async () => {
  const res = recorder();
  await protect({ headers: { 'x-applicant-session': generateApplicantSessionToken() } }, res, (error) => { throw error; });
  assert.equal(res.code, 401);
});

test('applicant session revocation clears only the matching short-lived session', async () => {
  const authorizationId = new mongoose.Types.ObjectId(); let filter; let update;
  await withStubs([[ApplicantAuthorization, 'updateOne', async (query, changes) => { filter = query; update = changes; return { modifiedCount: 1 }; }]], async () => {
    const res = recorder();
    await revokeApplicantSession({ applicant: { authorizationId } }, res, (error) => { throw error; });
    assert.equal(res.code, 200);
  });
  assert.deepEqual(filter, { _id: authorizationId, sessionRevokedAt: { $exists: false } });
  assert.ok(update.$set.sessionRevokedAt instanceof Date);
  assert.ok(update.$unset.sessionTokenHash);
  assert.ok(update.$unset.sessionExpiresAt);
});

test('reference and email cannot retrieve status or resubmit without applicant authorization', async () => {
  let lookups = 0; let updates = 0;
  const controller = require('./schoolApplicationController');
  await withStubs([
    [SchoolApplication, 'findById', () => { lookups += 1; throw new Error('must not lookup'); }],
    [School, 'findOneAndUpdate', () => { updates += 1; throw new Error('must not write'); }],
  ], async () => {
    const status = recorder();
    await controller.getApplicationStatus({ body: { referenceId: 'APP-7K9M2X', email: 'admin@example.org' } }, status, (error) => { throw error; });
    const resubmit = recorder();
    await controller.resubmitApplication({ body: { schoolName: 'Attacker School' } }, resubmit, (error) => { throw error; });
    assert.equal(status.code, 401);
    assert.equal(resubmit.code, 401);
  });
  assert.equal(lookups, 0);
  assert.equal(updates, 0);
});

test('verification token is one-time and concurrent verification creates at most one session', async () => {
  const raw = generateApplicantVerificationToken(); const appId = new mongoose.Types.ObjectId(); const adminId = new mongoose.Types.ObjectId();
  const application = { _id: appId, referenceId: 'APP-7K9M2X', initialAdminId: adminId };
  let consumed = false; let updateCount = 0; let successfulUpdates = 0; let updateFilter; let updateFields;
  await withStubs([
    [mongoose, 'startSession', async () => fakeSession()],
    [ApplicantAuthorization, 'findOne', (filter) => ({ session() { return this; }, lean: async () => consumed ? null : ({ _id: new mongoose.Types.ObjectId(), applicationId: appId, initialAdminId: adminId, verificationGeneration: 3 }) })],
    [SchoolApplication, 'findOne', () => ({ session() { return this; }, lean: async () => application })],
    [User, 'findOne', () => ({ select() { return this; }, session() { return this; }, lean: async () => ({ _id: adminId, email: 'admin@example.org' }) })],
    [ApplicantAuthorization, 'updateOne', async (filter, update) => {
      updateCount += 1; updateFilter = filter; updateFields = update;
      await new Promise((resolve) => setTimeout(resolve, 2));
      if (consumed) return { modifiedCount: 0 };
      consumed = true; successfulUpdates += 1; return { modifiedCount: 1 };
    }],
    [EmailOutbox, 'updateMany', async () => ({ modifiedCount: 0 })],
  ], async () => {
    const responses = [recorder(), recorder()];
    await Promise.all(responses.map((res) => verifyApplicantEmail({ body: { token: raw } }, res, (error) => { throw error; })));
    assert.deepEqual(responses.map((res) => res.code).sort(), [200, 400]);
    const success = responses.find((res) => res.code === 200);
    assert.equal(success.body.referenceId, application.referenceId);
    assert.equal(success.body.applicantSession.length, 43);
    assert.notEqual(hashApplicantToken(success.body.applicantSession), hashApplicantToken(raw));
    assert.equal(Object.hasOwn(success.body, 'verificationToken'), false);
  });
  assert.equal(updateCount, 2);
  assert.equal(successfulUpdates, 1);
  assert.equal(updateFilter.verificationTokenHash, hashApplicantToken(raw));
  assert.ok(updateFilter.verificationExpiresAt.$gt instanceof Date);
  assert.equal(updateFilter.verificationGeneration, 3);
  assert.ok(updateFields.$set.sessionExpiresAt > updateFields.$set.verifiedAt);
  assert.ok(updateFields.$unset.verificationTokenHash);
});

test('invalid and expired verification tokens are rejected without creating applicant sessions', async () => {
  let writes = 0; let lookupFilter;
  await withStubs([
    [mongoose, 'startSession', async () => fakeSession()],
    [ApplicantAuthorization, 'findOne', (filter) => { lookupFilter = filter; return { session() { return this; }, lean: async () => null }; }],
    [ApplicantAuthorization, 'updateOne', async () => { writes += 1; return { modifiedCount: 1 }; }],
  ], async () => {
    const malformed = recorder();
    await verifyApplicantEmail({ body: { token: 'short' } }, malformed, (error) => { throw error; });
    assert.equal(malformed.code, 400);
    const expired = recorder();
    await verifyApplicantEmail({ body: { token: generateApplicantVerificationToken() } }, expired, (error) => { throw error; });
    assert.equal(expired.code, 400);
  });
  assert.equal(writes, 0);
  assert.ok(lookupFilter.verificationExpiresAt.$gt instanceof Date);
  assert.deepEqual(lookupFilter.verifiedAt, { $exists: false });
});

test('wrong email resend returns the same generic response and does not queue a token', async () => {
  const appId = new mongoose.Types.ObjectId(); const adminId = new mongoose.Types.ObjectId();
  let emailFilter; let queued = 0; let drainSchedules = 0;
  const previousImmediate = global.setImmediate; global.setImmediate = () => { drainSchedules += 1; return 0; };
  try {
  await withStubs([
    [mongoose, 'startSession', async () => fakeSession()],
    [SchoolApplication, 'findOne', () => ({ session() { return this; }, lean: async () => ({ _id: appId, initialAdminId: adminId }) })],
    [User, 'findOne', (filter) => { emailFilter = filter; return { select() { return this; }, session() { return this; }, lean: async () => null }; }],
    [EmailOutbox, 'create', async () => { queued += 1; return []; }],
  ], async () => {
    const res = recorder();
    await resendApplicantVerification({ body: { referenceId: 'APP-7K9M2X', email: 'wrong@example.org' } }, res, (error) => { throw error; });
    assert.equal(res.code, 202);
    assert.match(res.body.message, /If the details match/);
  });
  } finally { global.setImmediate = previousImmediate; }
  assert.equal(emailFilter.email, 'wrong@example.org');
  assert.equal(queued, 0);
  assert.equal(drainSchedules, 0);
});

test('verified applicant can resubmit only the rejected application associated with its session', async () => {
  const appId = new mongoose.Types.ObjectId(); const adminId = new mongoose.Types.ObjectId(); const schoolId = new mongoose.Types.ObjectId();
  const app = { _id: appId, schoolId, initialAdminId: adminId };
  let schoolFilter; let appFilter; let historyEntry;
  await withStubs([
    [mongoose, 'startSession', async () => fakeSession()],
    [SchoolApplication, 'findOne', (filter) => ({ session() { return this; }, lean: async () => { assert.equal(String(filter._id), String(appId)); return app; } })],
    [User, 'findOne', () => ({ select() { return this; }, session() { return this; }, lean: async () => ({ _id: adminId, email: 'admin@example.org', name: 'Asha', isActive: true, isActivated: false }) })],
    [School, 'findOneAndUpdate', async (filter) => { schoolFilter = filter; return { _id: schoolId }; }],
    [SchoolApplication, 'updateOne', async (filter, update) => { appFilter = filter; historyEntry = update.$push.submissionHistory; return { modifiedCount: 1 }; }],
    [User, 'updateOne', async () => ({ matchedCount: 1 })],
    [EmailOutbox, 'updateMany', async () => ({ modifiedCount: 0 })],
  ], async () => {
    const res = recorder();
    await resubmitApplication({ applicant: { applicationId: appId, initialAdminId: adminId, referenceId: 'APP-7K9M2X' }, body: {
      schoolName: 'Updated School', address: '12 Main Road', schoolContactEmail: 'school@example.org',
      schoolContactPhone: '+919876543210', adminName: 'Asha Admin', adminPhone: '+919876543211',
    } }, res, (error) => { throw error; });
    assert.equal(res.code, 200);
    assert.equal(res.body.application.referenceId, 'APP-7K9M2X');
  });
  assert.deepEqual(schoolFilter, { _id: schoolId, approvalStatus: 'REJECTED' });
  assert.deepEqual(appFilter, { _id: appId, schoolId, initialAdminId: adminId });
  assert.equal(historyEntry.school.name, 'Updated School');
  assert.equal(historyEntry.initialAdmin.email, 'admin@example.org');
});

