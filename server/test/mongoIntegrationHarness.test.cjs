'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  assertEmptyDatabase,
  closeResources,
  createFixtureTracker,
  installOutboxIsolation,
  verifyMongoTarget,
} = require('../test-support/mongoIntegrationHarness.cjs');

test('non-empty dedicated databases are rejected without issuing writes', async () => {
  let writes = 0;
  const db = {
    listCollections: () => ({ toArray: async () => [{ name: 'users' }] }),
    collection: () => ({ deleteMany: async () => { writes += 1; } }),
  };
  await assert.rejects(assertEmptyDatabase(db), { code: 'INTEGRATION_DATABASE_NOT_EMPTY' });
  assert.equal(writes, 0);
});

test('wrong database and replica-set responses are rejected', async () => {
  const fakeMongoose = {
    connection: {
      db: { databaseName: 'gramattend_test_other_run_worker', admin: () => ({ command: async () => ({}) }) },
    },
  };
  await assert.rejects(verifyMongoTarget(fakeMongoose, { databaseName: 'gramattend_test_expected_worker' }), { code: 'INTEGRATION_DATABASE_MISMATCH' });

  fakeMongoose.connection.db.databaseName = 'gramattend_test_expected_worker';
  let commandCount = 0;
  fakeMongoose.connection.db.admin = () => ({ command: async (command) => {
    commandCount += 1;
    return command.ping ? { ok: 1 } : { setName: 'other', isWritablePrimary: true };
  } });
  await assert.rejects(verifyMongoTarget(fakeMongoose, { databaseName: 'gramattend_test_expected_worker' }), { code: 'INTEGRATION_REPLICA_SET_MISMATCH' });
  assert.equal(commandCount, 2);
});

test('fixture cleanup only deletes tracked _id values and continues after a deletion failure', async () => {
  const deleted = [];
  const failedId = '64b000000000000000000001';
  const successId = '64b000000000000000000002';
  const makeModel = (modelName) => ({
    modelName,
    collection: { collectionName: `${modelName.toLowerCase()}s` },
    async deleteOne(filter) {
      deleted.push({ modelName, filter });
      if (String(filter._id) === failedId) throw Object.assign(new Error('delete failed'), { code: 91 });
      return { deletedCount: 1 };
    },
  });
  const first = makeModel('First');
  const second = makeModel('Second');
  const mongoose = { Types: { ObjectId: class ObjectId { constructor(value) { this.value = String(value); } toString() { return this.value; } static isValid(value) { return /^[a-f\d]{24}$/i.test(String(value)); } } } };
  const tracker = createFixtureTracker({ models: [first, second], mongoose });
  tracker.track(first, failedId);
  tracker.track(second, successId);

  await assert.rejects(tracker.cleanup(), (error) => {
    assert.equal(error.code, 'INTEGRATION_FIXTURE_CLEANUP_FAILED');
    assert.deepEqual(error.failedRecords.map(({ id }) => id), [failedId]);
    return true;
  });
  assert.equal(deleted.length, 2);
  assert.deepEqual(deleted.map(({ filter }) => Object.keys(filter)), [['_id'], ['_id']]);
  assert.equal(tracker.tracked.get('Second').size, 0);
  assert.deepEqual([...tracker.tracked.get('First')], [failedId]);
});

test('email provider functions fail fast and outbox draining is replaced before app import', async () => {
  const activationEmail = {
    async sendActivationEmail() {},
    async sendApplicantVerificationEmail() {},
  };
  const activationOutbox = { async drainActivationOutbox() {} };
  const modules = {
    '../src/services/activationEmail': activationEmail,
    '../src/services/activationOutbox': activationOutbox,
  };
  const isolation = installOutboxIsolation({ requireModule: (name) => modules[name] });
  try {
    await assert.rejects(activationEmail.sendActivationEmail(), { code: 'INTEGRATION_EMAIL_BLOCKED' });
    await assert.rejects(activationEmail.sendApplicantVerificationEmail(), { code: 'INTEGRATION_EMAIL_BLOCKED' });
    await activationOutbox.drainActivationOutbox();
    assert.equal(isolation.providerAttempts, 2);
    assert.equal(isolation.drainAttempts, 1);
  } finally { isolation.restore(); }
  assert.equal(typeof activationEmail.sendActivationEmail, 'function');
  assert.equal(typeof activationOutbox.drainActivationOutbox, 'function');
});

test('server and mongoose connection are both closed even if server close fails', async () => {
  let disconnected = 0;
  const fakeMongoose = { connection: { readyState: 1 }, async disconnect() { disconnected += 1; } };
  const fakeServer = {
    listening: true,
    close(callback) { callback(new Error('close failed')); },
    closeAllConnections() {},
  };
  await assert.rejects(closeResources({ server: fakeServer, mongoose: fakeMongoose, connected: true }), { code: 'INTEGRATION_HARNESS_CLOSE_FAILED' });
  assert.equal(disconnected, 1);
});
