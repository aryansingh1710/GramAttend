const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const EmailOutbox = require('../models/EmailOutbox');
const SchoolApplication = require('../models/SchoolApplication');
const User = require('../models/User');
const ApplicantAuthorization = require('../models/ApplicantAuthorization');
const { drainActivationOutbox } = require('./activationOutbox');

async function withStubs(entries, run) {
  const previous = entries.map(([obj, key]) => [obj, key, Object.getOwnPropertyDescriptor(obj, key)]);
  entries.forEach(([obj, key, value]) => Object.defineProperty(obj, key, { configurable: true, writable: true, value }));
  try { await run(); } finally { for (const [obj, key, descriptor] of previous.reverse()) descriptor ? Object.defineProperty(obj, key, descriptor) : delete obj[key]; }
}

function fixture(sendEmail, purpose = 'ADMIN_ACTIVATION', userState = {}) {
  const applicationId = new mongoose.Types.ObjectId(); const userId = new mongoose.Types.ObjectId(); const outboxId = new mongoose.Types.ObjectId();
  const now = new Date(Date.now() + 60000);
  const item = { _id: outboxId, applicationId, userId, purpose, to: 'admin@example.org', generation: 1, attempts: 0, tokenCiphertext: 'cipher', tokenIv: 'iv', tokenTag: 'tag' };
  const writes = []; const emailCalls = [];
  let claimed = false;
  const stubs = [
    [EmailOutbox, 'findOneAndUpdate', () => ({ select() { return this; }, lean: async () => { if (claimed) return null; claimed = true; return item; } })],
    [EmailOutbox, 'updateOne', async (filter, update) => { writes.push({ type: 'outbox', filter, update }); return { modifiedCount: 1 }; }],
    [SchoolApplication, 'findById', () => ({ select() { return this; }, lean: async () => ({ activationGeneration: 1, initialAdminId: userId }) })],
    [SchoolApplication, 'updateOne', async (filter, update) => { writes.push({ type: 'application', filter, update }); return { modifiedCount: 1 }; }],
    [User, 'findById', () => ({ select() { return this; }, lean: async () => ({ email: 'admin@example.org', isActive: false, isActivated: false, activationGeneration: 1, activationTokenExpiresAt: now, ...userState }) })],
    [ApplicantAuthorization, 'findOne', () => ({ select() { return this; }, lean: async () => ({ verificationTokenHash: 'token-hash', verificationGeneration: 1, verificationExpiresAt: now }) })],
  ];
  return { applicationId, item, writes, emailCalls, stubs, sendEmail: async (message) => { emailCalls.push(message); return sendEmail(message); } };
}

test('outbox records SENT only after the provider accepts the activation email', async () => {
  const f = fixture(async () => ({ accepted: true }));
  await withStubs(f.stubs, () => drainActivationOutbox({ clientUrl: 'https://gram.example/', decryptToken: () => 'token-test-value', sendEmail: f.sendEmail }));
  const sent = f.writes.find((write) => write.type === 'outbox' && write.update.$set.status === 'SENT');
  assert.ok(sent);
  assert.equal(f.writes.find((write) => write.type === 'application').update.$set.activationDeliveryStatus, 'SENT');
  assert.equal(f.emailCalls[0].to, 'admin@example.org');
  assert.equal(f.emailCalls[0].activationUrl, 'https://gram.example/activate?token=token-test-value');
});

test('applicant verification outbox uses a URL fragment and never changes admin activation delivery status', async () => {
  const f = fixture(async () => ({ accepted: true }), 'APPLICANT_VERIFICATION');
  const verificationCalls = [];
  await withStubs(f.stubs, () => drainActivationOutbox({
    clientUrl: 'https://gram.example/', decryptToken: () => 'token-test-value',
    sendVerificationEmail: async (message) => { verificationCalls.push(message); return { accepted: true }; },
  }));
  assert.equal(f.writes.find((write) => write.type === 'outbox').update.$set.status, 'SENT');
  assert.deepEqual(verificationCalls, [{ to: 'admin@example.org', verificationUrl: 'https://gram.example/applicant-verify#token=token-test-value' }]);
  assert.equal(f.writes.some((write) => write.type === 'application'), false);
});

test('applicant verification provider failure retries without falsely marking the activation delivery failed', async () => {
  const f = fixture(async () => ({ accepted: true }), 'APPLICANT_VERIFICATION');
  await withStubs(f.stubs, () => drainActivationOutbox({
    clientUrl: 'https://gram.example/', decryptToken: () => 'token-test-value',
    sendVerificationEmail: async () => { throw Object.assign(new Error('provider failure'), { code: 'TEMPORARY_FAILURE' }); },
  }));
  assert.equal(f.writes.find((write) => write.type === 'outbox').update.$set.status, 'RETRYING');
  assert.equal(f.writes.some((write) => write.type === 'application'), false);
});

test('outbox refuses to send a one-time token to an address other than the linked initial admin', async () => {
  const f = fixture(async () => ({ accepted: true }));
  f.item.to = 'attacker@example.net';
  await withStubs(f.stubs, () => drainActivationOutbox({ clientUrl: 'https://gram.example', decryptToken: () => 'token-test-value', sendEmail: f.sendEmail }));
  assert.equal(f.emailCalls.length, 0);
  assert.equal(f.writes[0].update.$set.status, 'CANCELLED');
});

test('outbox continues to support legacy active but unactivated initial admins', async () => {
  const f = fixture(async () => ({ accepted: true }), 'ADMIN_ACTIVATION', { isActive: true });
  await withStubs(f.stubs, () => drainActivationOutbox({
    clientUrl: 'https://gram.example', decryptToken: () => 'token-test-value', sendEmail: f.sendEmail,
  }));
  assert.equal(f.emailCalls.length, 1);
  assert.equal(f.writes.find((write) => write.type === 'outbox').update.$set.status, 'SENT');
});

test('outbox does not send activation to an already activated but deactivated admin', async () => {
  const f = fixture(async () => ({ accepted: true }), 'ADMIN_ACTIVATION', { isActive: false, isActivated: true });
  await withStubs(f.stubs, () => drainActivationOutbox({
    clientUrl: 'https://gram.example', decryptToken: () => 'token-test-value', sendEmail: f.sendEmail,
  }));
  assert.equal(f.emailCalls.length, 0);
  assert.equal(f.writes[0].update.$set.status, 'CANCELLED');
});

test('outbox records retry state without claiming delivery when the provider fails', async () => {
  const f = fixture(async () => { throw Object.assign(new Error('private provider response'), { code: 'TEMPORARY_FAILURE' }); });
  await withStubs(f.stubs, () => drainActivationOutbox({ clientUrl: 'https://gram.example', decryptToken: () => 'token-test-value', sendEmail: f.sendEmail }));
  const retry = f.writes.find((write) => write.type === 'outbox' && write.update.$set.status === 'RETRYING');
  assert.ok(retry);
  assert.equal(retry.update.$set.lastErrorCode, 'TEMPORARY_FAILURE');
  assert.equal(f.writes.find((write) => write.type === 'application').update.$set.activationDeliveryStatus, 'RETRYING');
  assert.equal(f.writes.some((write) => write.update.$set.status === 'SENT'), false);
});
