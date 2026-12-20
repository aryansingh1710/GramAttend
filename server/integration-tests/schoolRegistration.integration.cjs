'use strict';

const crypto = require('node:crypto');
const jwt = require('jsonwebtoken');
const { after, before, test } = require('node:test');
const assert = require('node:assert/strict');
const { startMongoIntegrationHarness } = require('../test-support/mongoIntegrationHarness.cjs');
const { decryptActivationToken, hashActivationToken, hashApplicantToken, hashSchoolContact } = require('../src/utils/schoolApplication');

let harness;
let ApplicantAuthorization;
let EmailOutbox;
let School;
let SchoolApplication;
let User;
let superAdmin;
let superAdminToken;
let realOutboxDrain;
let emailProvidersEnabledForTest = false;

before(async () => {
  harness = await startMongoIntegrationHarness();
  ({ ApplicantAuthorization, EmailOutbox, School, SchoolApplication, User } = harness.models);
  superAdmin = await harness.createFixture(User, {
    name: 'Integration Super Admin',
    email: `super-admin-${crypto.randomBytes(8).toString('hex')}@example.org`,
    password: 'unused-test-password',
    role: 'SUPER_ADMIN',
    assignedClasses: [],
    isActive: true,
    isActivated: true,
    tokenVersion: 0,
  });
  const { generateToken } = require('../src/utils/token');
  superAdminToken = generateToken({ id: superAdmin._id.toString(), role: 'SUPER_ADMIN', tokenVersion: 0 });
});

after(async () => {
  if (harness) await harness.close();
});

function registrationPayload(label) {
  const tag = `${Date.now().toString(36)}${crypto.randomBytes(8).toString('hex')}`;
  const phone = () => `+91${crypto.randomInt(1000000000, 9999999999)}`;
  return {
    schoolName: `Integration School ${label} ${tag}`,
    address: `Test address ${tag}`,
    schoolContactEmail: `school-${tag}@example.org`,
    schoolContactPhone: phone(),
    adminName: `Integration Admin ${label}`,
    adminEmail: `admin-${tag}@example.org`,
    adminPhone: phone(),
  };
}

function observeRegistrationWrites({ failAfterModel } = {}) {
  const models = [School, User, SchoolApplication, ApplicantAuthorization, EmailOutbox];
  const originals = new Map();
  const records = new Map(models.map((model) => [model.modelName, []]));
  let injected = false;

  for (const model of models) {
    const originalCreate = model.create;
    originals.set(model, originalCreate);
    model.create = async function (...args) {
      const created = await originalCreate.apply(this, args);
      const documents = Array.isArray(created) ? created : [created];
      for (const document of documents) {
        harness.track(model, document);
        records.get(model.modelName).push(document);
      }
      if (model.modelName === failAfterModel) {
        injected = true;
        throw new Error('Test-only failure after real MongoDB outbox insert.');
      }
      return created;
    };
  }

  return {
    records,
    get injected() { return injected; },
    restore() {
      for (const [model, originalCreate] of originals) model.create = originalCreate;
    },
  };
}

async function register(label, { failAfterModel } = {}) {
  const payload = registrationPayload(label);
  const writes = observeRegistrationWrites({ failAfterModel });
  let response;
  try {
    response = await harness.request('/api/school-applications/register', { method: 'POST', body: payload });
  } finally {
    writes.restore();
  }
  return { payload, writes, response };
}

async function count(model, filter) {
  return model.countDocuments(filter);
}

function authHeaders(token = superAdminToken) {
  return { authorization: `Bearer ${token}` };
}

async function approve(applicationId, decision = 'APPROVED', reason) {
  return harness.request(`/api/super-admin/applications/${applicationId}/decision`, {
    method: 'PATCH',
    headers: authHeaders(),
    body: { decision, ...(reason ? { reason } : {}) },
  });
}

async function readOutboxToken(record) {
  const complete = await EmailOutbox.findById(record._id)
    .select('+tokenCiphertext +tokenIv +tokenTag').lean();
  assert.ok(complete);
  return decryptActivationToken(complete);
}

async function applicantSessionFor(authorizationOutbox) {
  const token = await readOutboxToken(authorizationOutbox);
  const response = await harness.request('/api/school-applications/verify-email', {
    method: 'POST', body: { token },
  });
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.status, 'success');
  assert.equal(typeof body.applicantSession, 'string');
  return { token, session: body.applicantSession };
}

function enableStubbedOutboxDelivery() {
  if (emailProvidersEnabledForTest) return;
  // Restore only the original drain function. Its default provider references
  // are still fail-fast stubs; every integration call below injects local stubs.
  harness.emailIsolation.restore();
  realOutboxDrain = require('../src/services/activationOutbox').drainActivationOutbox;
  emailProvidersEnabledForTest = true;
}

async function deliverQueuedEmails() {
  enableStubbedOutboxDelivery();
  const verificationMessages = [];
  const activationMessages = [];
  await realOutboxDrain({
    clientUrl: 'https://integration.invalid',
    decryptToken: decryptActivationToken,
    sendVerificationEmail: async (message) => {
      verificationMessages.push(message);
      return { accepted: true, providerId: 'test-verification-accepted' };
    },
    sendEmail: async (message) => {
      activationMessages.push(message);
      return { accepted: true, providerId: 'test-activation-accepted' };
    },
  });
  return { verificationMessages, activationMessages };
}

async function activateFromUrl(message, password = 'NewStrong1!Password') {
  const match = /\/activate\?token=([^&]+)/.exec(message.activationUrl);
  assert.ok(match, 'activation URL contains a token for the test client');
  const token = decodeURIComponent(match[1]);
  const tokenUser = await User.findOne({ activationTokenHash: hashActivationToken(token) })
    .select('+activationTokenExpiresAt').lean();
  assert.ok(tokenUser, 'activation email token matches the stored activation-token hash');
  assert.equal(tokenUser.isActivated, false);
  assert.ok(tokenUser.activationTokenExpiresAt > new Date());
  assert.equal(await School.countDocuments({ _id: tokenUser.schoolId, approvalStatus: 'APPROVED' }), 1);
  const response = await harness.request('/api/school-applications/activate', {
    method: 'POST', body: { token, password, confirmPassword: password },
  });
  return { response, token };
}

async function createLegacyPendingApplication() {
  const payload = registrationPayload('legacy');
  const school = await harness.createFixture(School, {
    name: payload.schoolName,
    address: payload.address,
    contactEmail: payload.schoolContactEmail,
    contactPhone: payload.schoolContactPhone,
    schoolCode: `GRAM-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
    approvalStatus: 'PENDING',
  });
  const { hashPassword } = require('../src/utils/password');
  const admin = await harness.createFixture(User, {
    name: payload.adminName,
    email: payload.adminEmail,
    phone: payload.adminPhone,
    password: await hashPassword('LegacyDummy1!Password'),
    role: 'ADMIN',
    schoolId: school._id,
    isActive: true,
    isActivated: false,
    tokenVersion: 4,
  });
  const application = await harness.createFixture(SchoolApplication, {
    referenceId: `APP-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
    schoolContactKey: hashSchoolContact(payload.schoolContactEmail),
    schoolId: school._id,
    initialAdminId: admin._id,
    submittedAt: new Date(),
  });
  const applicantSession = crypto.randomBytes(32).toString('base64url');
  const authorization = await harness.createFixture(ApplicantAuthorization, {
    applicationId: application._id,
    initialAdminId: admin._id,
    verifiedAt: new Date(),
    sessionTokenHash: hashApplicantToken(applicantSession),
    sessionExpiresAt: new Date(Date.now() + 10 * 60 * 1000),
  });
  return { payload, school, admin, application, authorization, applicantSession };
}

test('new initial Admin lifecycle stays inactive until approved activation', async () => {
  const { payload, writes, response: registrationResponse } = await register('new-flow');
  assert.equal(registrationResponse.status, 202);
  assert.deepEqual(await registrationResponse.json(), {
    status: 'success',
    message: 'If these details are eligible, check the initial administrator email for next steps.',
  });
  for (const model of [School, User, SchoolApplication, ApplicantAuthorization, EmailOutbox]) {
    assert.equal(writes.records.get(model.modelName).length, 1, `${model.modelName} was created once`);
  }
  const [createdSchool] = writes.records.get('School');
  const [createdAdmin] = writes.records.get('User');
  const [createdApplication] = writes.records.get('SchoolApplication');
  const [createdAuthorization] = writes.records.get('ApplicantAuthorization');

  assert.equal(await count(School, { schoolCode: createdSchool.schoolCode, contactEmail: payload.schoolContactEmail }), 1);
  assert.equal(await count(User, { email: payload.adminEmail, phone: payload.adminPhone }), 1);
  assert.equal(await count(SchoolApplication, { referenceId: createdApplication.referenceId }), 1);
  assert.equal(await count(ApplicantAuthorization, { applicationId: createdApplication._id }), 1);
  assert.equal(await count(EmailOutbox, { applicationId: createdApplication._id, purpose: 'APPLICANT_VERIFICATION' }), 1);

  let school = await School.findById(createdSchool._id).lean();
  let admin = await User.findById(createdAdmin._id).lean();
  const application = await SchoolApplication.findById(createdApplication._id).lean();
  const authorization = await ApplicantAuthorization.findById(createdAuthorization._id).lean();
  assert.equal(school.approvalStatus, 'PENDING');
  assert.equal(admin.isActive, false);
  assert.equal(admin.isActivated, false);
  assert.equal(admin.tokenVersion, 0);
  assert.equal(String(admin.schoolId), String(school._id));
  assert.equal(String(application.schoolId), String(school._id));
  assert.equal(String(application.initialAdminId), String(admin._id));
  assert.equal(String(authorization.applicationId), String(application._id));
  assert.equal(String(authorization.initialAdminId), String(admin._id));
  assert.match(application.referenceId, /^APP-[A-Z\d]{6}$/);
  assert.ok(school.schoolCode);

  const loginBeforeActivation = await harness.request('/api/auth/login', {
    method: 'POST', body: { email: payload.adminEmail, password: 'NotTheRandomTemporaryPassword1!' },
  });
  assert.equal(loginBeforeActivation.status, 401);
  assert.equal(Object.hasOwn(await loginBeforeActivation.json(), 'token'), false);

  const verificationEmail = await deliverQueuedEmails();
  assert.equal(verificationEmail.verificationMessages.length, 1);
  assert.equal(verificationEmail.activationMessages.length, 0);
  assert.match(verificationEmail.verificationMessages[0].verificationUrl, /#token=/);
  assert.equal(harness.emailIsolation.providerAttempts, 0);
  assert.ok(harness.emailIsolation.drainAttempts >= 1);

  const verificationResend = await harness.request('/api/school-applications/resend-verification', {
    method: 'POST', body: { referenceId: application.referenceId, email: payload.adminEmail },
  });
  assert.equal(verificationResend.status, 202);
  admin = await User.findById(createdAdmin._id).lean();
  assert.equal(admin.isActive, false);
  assert.equal(admin.isActivated, false);
  const resentVerificationEmail = await deliverQueuedEmails();
  assert.equal(resentVerificationEmail.verificationMessages.length, 1);
  const resentVerificationToken = /#token=([^#]+)/.exec(resentVerificationEmail.verificationMessages[0].verificationUrl);
  assert.ok(resentVerificationToken);
  const verificationToken = decodeURIComponent(resentVerificationToken[1]);
  const verificationResponse = await harness.request('/api/school-applications/verify-email', {
    method: 'POST', body: { token: verificationToken },
  });
  assert.equal(verificationResponse.status, 200);
  const verifiedApplicant = await verificationResponse.json();
  const applicantSession = verifiedApplicant.applicantSession;
  assert.ok(applicantSession);

  const applicantStatus = await harness.request('/api/school-applications/status', {
    headers: { 'x-applicant-session': applicantSession },
  });
  assert.equal(applicantStatus.status, 200);
  assert.equal((await applicantStatus.json()).application.status, 'PENDING');
  const adminApiAttempt = await harness.request('/api/classes', {
    headers: { 'x-applicant-session': applicantSession },
  });
  assert.equal(adminApiAttempt.status, 401);

  const approvalResponse = await approve(createdApplication._id.toString());
  assert.equal(approvalResponse.status, 200);
  school = await School.findById(createdSchool._id).lean();
  admin = await User.findById(createdAdmin._id).lean();
  assert.equal(school.approvalStatus, 'APPROVED');
  assert.equal(admin.isActive, false);
  assert.equal(admin.isActivated, false);
  assert.equal(admin.tokenVersion, 0);

  const activationResend = await harness.request('/api/school-applications/resend-activation', {
    method: 'POST', headers: { 'x-applicant-session': applicantSession },
  });
  assert.equal(activationResend.status, 200);
  admin = await User.findById(createdAdmin._id).lean();
  assert.equal(admin.isActive, false);
  assert.equal(admin.isActivated, false);
  const activationRows = await EmailOutbox.find({ applicationId: application._id, purpose: 'ADMIN_ACTIVATION' }).sort({ generation: 1 }).lean();
  assert.equal(activationRows.length, 2);
  assert.equal(activationRows[0].status, 'CANCELLED');
  assert.equal(activationRows[1].status, 'PENDING');
  const activationOutbox = await EmailOutbox.findById(activationRows[1]._id)
    .select('+tokenCiphertext +tokenIv +tokenTag').lean();
  assert.ok(activationOutbox);
  assert.equal(activationOutbox.status, 'PENDING');
  const activationEmail = await deliverQueuedEmails();
  assert.equal(activationEmail.activationMessages.length, 1);
  assert.equal(activationEmail.verificationMessages.length, 0);

  const { response: activationResponse } = await activateFromUrl(activationEmail.activationMessages[0]);
  assert.equal(activationResponse.status, 200);
  assert.deepEqual(await activationResponse.json(), {
    status: 'success', message: 'Account activated. You may now sign in.',
  });
  admin = await User.findById(createdAdmin._id).lean();
  assert.equal(admin.isActive, true);
  assert.equal(admin.isActivated, true);
  assert.equal(admin.tokenVersion, 1);
  assert.equal(admin.activationTokenHash, undefined);

  const revokedApplicantStatus = await harness.request('/api/school-applications/status', {
    headers: { 'x-applicant-session': applicantSession },
  });
  assert.equal(revokedApplicantStatus.status, 401);

  const freshLogin = await harness.request('/api/auth/login', {
    method: 'POST', body: { email: payload.adminEmail, password: 'NewStrong1!Password' },
  });
  assert.equal(freshLogin.status, 200);
  const freshLoginBody = await freshLogin.json();
  assert.equal(jwt.verify(freshLoginBody.token, process.env.JWT_SECRET).tokenVersion, 1);
  assert.equal((await harness.request('/api/auth/me', { headers: authHeaders(freshLoginBody.token) })).status, 200);
});

test('rejection and applicant resubmission preserve the inactive unactivated state', async () => {
  const { payload, writes, response } = await register('resubmit-flow');
  assert.equal(response.status, 202);
  const [schoolRecord] = writes.records.get('School');
  const [adminRecord] = writes.records.get('User');
  const [applicationRecord] = writes.records.get('SchoolApplication');
  const [verificationOutbox] = writes.records.get('EmailOutbox');
  const { session } = await applicantSessionFor(verificationOutbox);

  const rejection = await approve(applicationRecord._id.toString(), 'REJECTED', 'Provide corrected contact details.');
  assert.equal(rejection.status, 200);
  let school = await School.findById(schoolRecord._id).lean();
  let admin = await User.findById(adminRecord._id).lean();
  assert.equal(school.approvalStatus, 'REJECTED');
  assert.equal(admin.isActive, false);
  assert.equal(admin.isActivated, false);

  const status = await harness.request('/api/school-applications/status', { headers: { 'x-applicant-session': session } });
  assert.equal(status.status, 200);
  assert.equal((await status.json()).application.status, 'REJECTED');
  const resubmission = await harness.request('/api/school-applications/resubmit', {
    method: 'POST',
    headers: { 'x-applicant-session': session },
    body: {
      schoolName: `${payload.schoolName} Revised`,
      address: payload.address,
      schoolContactEmail: payload.schoolContactEmail,
      schoolContactPhone: payload.schoolContactPhone,
      adminName: `${payload.adminName} Revised`,
      adminPhone: payload.adminPhone,
    },
  });
  assert.equal(resubmission.status, 200);
  school = await School.findById(schoolRecord._id).lean();
  admin = await User.findById(adminRecord._id).lean();
  const application = await SchoolApplication.findById(applicationRecord._id).lean();
  assert.equal(school.approvalStatus, 'PENDING');
  assert.equal(admin.isActive, false);
  assert.equal(admin.isActivated, false);
  assert.equal(application.submissionHistory.length, 2);
});

test('failed activation rolls back both account flags, token version, and applicant-session revocation', async () => {
  const { writes, response: registrationResponse } = await register('activation-rollback');
  assert.equal(registrationResponse.status, 202);
  const [adminRecord] = writes.records.get('User');
  const [applicationRecord] = writes.records.get('SchoolApplication');
  const [verificationOutbox] = writes.records.get('EmailOutbox');
  const { session } = await applicantSessionFor(verificationOutbox);
  assert.equal((await approve(applicationRecord._id.toString())).status, 200);

  const activationEmail = await deliverQueuedEmails();
  assert.equal(activationEmail.activationMessages.length, 1);
  const match = /\/activate\?token=([^&]+)/.exec(activationEmail.activationMessages[0].activationUrl);
  assert.ok(match);
  const activationToken = decodeURIComponent(match[1]);
  const before = await User.findById(adminRecord._id).select('+activationTokenHash').lean();
  assert.equal(before.isActive, false);
  assert.equal(before.isActivated, false);

  const originalUpdateMany = EmailOutbox.updateMany;
  let failureInjected = false;
  EmailOutbox.updateMany = async function (...args) {
    const result = await originalUpdateMany.apply(this, args);
    failureInjected = true;
    throw new Error('Test-only activation transaction failure after real user update.');
  };
  let activationResponse;
  try {
    activationResponse = await harness.request('/api/school-applications/activate', {
      method: 'POST', body: { token: activationToken, password: 'NewStrong1!Password', confirmPassword: 'NewStrong1!Password' },
    });
  } finally {
    EmailOutbox.updateMany = originalUpdateMany;
  }

  assert.equal(failureInjected, true, `failure injection stage; activation response was ${activationResponse.status}: ${JSON.stringify(await activationResponse.clone().json())}`);
  assert.equal(activationResponse.status, 500);
  const after = await User.findById(adminRecord._id).select('+activationTokenHash').lean();
  const authorization = await ApplicantAuthorization.findOne({ applicationId: applicationRecord._id }).lean();
  assert.equal(after.isActive, false);
  assert.equal(after.isActivated, false);
  assert.equal(after.tokenVersion, 0);
  assert.equal(after.activationTokenHash, before.activationTokenHash);
  assert.equal(authorization.sessionRevokedAt, undefined);
  assert.equal((await harness.request('/api/school-applications/status', { headers: { 'x-applicant-session': session } })).status, 200);
});

test('legacy active but unactivated applications still approve and activate', async () => {
  const legacy = await createLegacyPendingApplication();
  const applicantStatus = await harness.request('/api/school-applications/status', {
    headers: { 'x-applicant-session': legacy.applicantSession },
  });
  assert.equal(applicantStatus.status, 200);

  const approval = await approve(legacy.application._id.toString());
  assert.equal(approval.status, 200);
  const pendingAdmin = await User.findById(legacy.admin._id).lean();
  assert.equal(pendingAdmin.isActive, true);
  assert.equal(pendingAdmin.isActivated, false);

  const activationEmail = await deliverQueuedEmails();
  assert.equal(activationEmail.activationMessages.length, 1);
  const { response } = await activateFromUrl(activationEmail.activationMessages[0], 'LegacyStrong1!Password');
  assert.equal(response.status, 200, `legacy activation failed: ${JSON.stringify(await response.clone().json())}`);
  const activatedAdmin = await User.findById(legacy.admin._id).lean();
  assert.equal(activatedAdmin.isActive, true);
  assert.equal(activatedAdmin.isActivated, true);
  assert.equal(activatedAdmin.tokenVersion, 5);
  const revokedStatus = await harness.request('/api/school-applications/status', {
    headers: { 'x-applicant-session': legacy.applicantSession },
  });
  assert.equal(revokedStatus.status, 401);
});

test('existing active and activated legacy Admin accounts can still log in', async () => {
  const payload = registrationPayload('existing-account');
  const school = await harness.createFixture(School, {
    name: payload.schoolName,
    address: payload.address,
    schoolCode: `GRAM-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
    approvalStatus: 'APPROVED',
  });
  const { hashPassword } = require('../src/utils/password');
  const password = 'ExistingStrong1!Password';
  const admin = await harness.createFixture(User, {
    name: payload.adminName,
    email: payload.adminEmail,
    phone: payload.adminPhone,
    password: await hashPassword(password),
    role: 'ADMIN',
    schoolId: school._id,
    assignedClasses: [],
    isActive: true,
    isActivated: true,
    tokenVersion: 3,
  });
  const login = await harness.request('/api/auth/login', { method: 'POST', body: { email: admin.email, password } });
  assert.equal(login.status, 200);
  assert.equal(jwt.verify((await login.json()).token, process.env.JWT_SECRET).tokenVersion, 3);
});

test('registration transaction abort leaves no partial documents', async () => {
  const { payload, writes, response } = await register('registration-rollback', { failAfterModel: 'EmailOutbox' });
  assert.equal(writes.injected, true, 'failure was injected after the real EmailOutbox insert');
  assert.equal(response.status, 500);
  assert.deepEqual(await response.json(), { status: 'error', message: 'Unable to process the school application.' });
  for (const model of [School, User, SchoolApplication, ApplicantAuthorization, EmailOutbox]) {
    const docs = writes.records.get(model.modelName);
    assert.equal(docs.length, 1, `${model.modelName} write was reached`);
    assert.equal(await count(model, { _id: docs[0]._id }), 0, `${model.modelName} insert rolled back`);
  }
  const [application] = writes.records.get('SchoolApplication');
  const [admin] = writes.records.get('User');
  assert.equal(await count(School, { contactEmail: payload.schoolContactEmail }), 0);
  assert.equal(await count(User, { email: payload.adminEmail }), 0);
  assert.equal(await count(SchoolApplication, { referenceId: application.referenceId }), 0);
  assert.equal(await count(EmailOutbox, { applicationId: application._id, userId: admin._id }), 0);
});
