const test = require('node:test');
const assert = require('node:assert/strict');
const {
  decryptActivationToken, encryptActivationToken, generateActivationToken,
  generateApplicantSessionToken, generateApplicantVerificationToken, hashApplicantToken,
  generateApplicationReference, generateSchoolCode, hashActivationToken,
  APPLICANT_SESSION_TTL_MS, APPLICANT_VERIFICATION_TTL_MS,
  validateApplicantCorrection, validateRegistration,
} = require('./schoolApplication');

const valid = {
  schoolName: 'Green Valley School', address: '12 Main Road',
  schoolContactEmail: 'SCHOOL@example.org', schoolContactPhone: '+919876543210',
  adminName: 'Asha Admin', adminEmail: 'ADMIN@example.org', adminPhone: '+919876543211',
};

test('school and application references use generated formats and do not collide in a sample', () => {
  const schools = new Set(Array.from({ length: 100 }, generateSchoolCode));
  const applications = new Set(Array.from({ length: 100 }, generateApplicationReference));
  assert.equal(schools.size, 100);
  assert.equal(applications.size, 100);
  assert.match([...schools][0], /^GRAM-[A-Z2-9]{6}$/);
  assert.match([...applications][0], /^APP-[A-Z2-9]{6}$/);
});

test('registration validation normalizes contacts and rejects client-controlled fields', () => {
  const value = validateRegistration(valid);
  assert.equal(value.adminEmail, 'admin@example.org');
  assert.equal(value.schoolContactEmail, 'school@example.org');
  assert.equal(validateRegistration({ ...valid, schoolCode: 'ATTACKER-CODE' }), null);
  assert.equal(validateRegistration({ ...valid, approvalStatus: 'APPROVED' }), null);
  assert.equal(validateRegistration({ ...valid, role: 'SUPER_ADMIN' }), null);
  assert.equal(validateRegistration({ ...valid, adminPhone: '' }), null);
});

test('applicant corrections accept only editable fields and reject identity and protected fields', () => {
  const corrected = validateApplicantCorrection({
    schoolName: 'Updated School', address: valid.address,
    schoolContactEmail: valid.schoolContactEmail, schoolContactPhone: valid.schoolContactPhone,
    adminName: valid.adminName, adminPhone: valid.adminPhone,
  });
  assert.equal(corrected.schoolName, 'Updated School');
  for (const protectedField of ['referenceId', 'email', 'adminEmail', 'schoolCode', 'role', 'schoolId', 'approvalStatus', 'initialAdminId', 'approvedBy', 'activationTokenHash']) {
    assert.equal(validateApplicantCorrection({ ...corrected, [protectedField]: 'attacker-value' }), null, protectedField);
  }
});

test('applicant email verification and in-memory session tokens are independent high-entropy values with bounded expiry', () => {
  const verificationToken = generateApplicantVerificationToken();
  const sessionToken = generateApplicantSessionToken();
  assert.match(verificationToken, /^[A-Za-z0-9_-]{43}$/);
  assert.match(sessionToken, /^[A-Za-z0-9_-]{43}$/);
  assert.notEqual(verificationToken, sessionToken);
  assert.notEqual(hashApplicantToken(verificationToken), verificationToken);
  assert.equal(APPLICANT_VERIFICATION_TTL_MS, 60 * 60 * 1000);
  assert.equal(APPLICANT_SESSION_TTL_MS, 15 * 60 * 1000);
});

test('activation token is random, hashed for lookup, and only encrypted outbox data is persisted', () => {
  const token = generateActivationToken();
  assert.ok(token.length >= 40);
  assert.notEqual(hashActivationToken(token), token);
  const testKey = 'ab'.repeat(32);
  const envelope = encryptActivationToken(token, testKey);
  assert.equal(envelope.tokenCiphertext.includes(token), false);
  assert.equal(decryptActivationToken(envelope, testKey), token);
  const context = { purpose: 'APPLICANT_VERIFICATION', applicationId: 'app-id', userId: 'admin-id', generation: 2, to: 'ADMIN@example.org' };
  const authenticatedEnvelope = { ...context, ...encryptActivationToken(token, testKey, context) };
  assert.equal(decryptActivationToken(authenticatedEnvelope, testKey), token);
  assert.throws(() => decryptActivationToken({ ...authenticatedEnvelope, to: 'attacker@example.org' }, testKey));
});
