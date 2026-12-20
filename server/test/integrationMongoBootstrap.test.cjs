'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { connectIntegrationMongo, validateIntegrationMongoConfig } = require('../scripts/integrationMongoBootstrap');

const validUri = 'mongodb://127.0.0.1:27018/gramattend_test_run123_worker1?directConnection=true';
const validEnv = () => ({ NODE_ENV: 'test', GRAMATTEND_TEST_MONGODB_URI: validUri });

function rejectsConfig(env, expectedMessage) {
  assert.throws(() => validateIntegrationMongoConfig(env), (error) => {
    assert.equal(error.code, 'UNSAFE_TEST_MONGODB_CONFIGURATION');
    assert.match(error.message, expectedMessage);
    if (env.GRAMATTEND_TEST_MONGODB_URI) {
      assert.equal(error.message.includes(env.GRAMATTEND_TEST_MONGODB_URI), false);
    }
    return true;
  });
}

test('requires NODE_ENV=test', () => {
  const env = validEnv();
  delete env.NODE_ENV;
  rejectsConfig(env, /NODE_ENV must be test/);
  rejectsConfig({ ...validEnv(), NODE_ENV: 'development' }, /NODE_ENV must be test/);
});

test('requires GRAMATTEND_TEST_MONGODB_URI and never falls back to MONGODB_URI', () => {
  rejectsConfig({ NODE_ENV: 'test' }, /GRAMATTEND_TEST_MONGODB_URI is required/);
  rejectsConfig({ NODE_ENV: 'test', MONGODB_URI: validUri }, /GRAMATTEND_TEST_MONGODB_URI is required/);
});

test('rejects an unapproved hostname and port', () => {
  rejectsConfig({ ...validEnv(), GRAMATTEND_TEST_MONGODB_URI: validUri.replace('127.0.0.1', 'localhost') }, /approved local MongoDB host and port/);
  rejectsConfig({ ...validEnv(), GRAMATTEND_TEST_MONGODB_URI: validUri.replace('27018', '27017') }, /approved local MongoDB host and port/);
});

test('rejects credentials and multiple hosts', () => {
  rejectsConfig({ ...validEnv(), GRAMATTEND_TEST_MONGODB_URI: 'mongodb://user:pass@127.0.0.1:27018/gramattend_test_run123_worker1?directConnection=true' }, /credentials are not permitted/);
  rejectsConfig({ ...validEnv(), GRAMATTEND_TEST_MONGODB_URI: 'mongodb://127.0.0.1:27018,127.0.0.2:27018/gramattend_test_run123_worker1?directConnection=true' }, /approved local MongoDB host and port/);
});

test('requires directConnection=true and rejects unexpected URI options', () => {
  rejectsConfig({ ...validEnv(), GRAMATTEND_TEST_MONGODB_URI: 'mongodb://127.0.0.1:27018/gramattend_test_run123_worker1' }, /directConnection=true must be the only URI option/);
  rejectsConfig({ ...validEnv(), GRAMATTEND_TEST_MONGODB_URI: `${validUri}&retryWrites=true` }, /directConnection=true must be the only URI option/);
});

test('rejects database names outside the dedicated run and worker pattern', () => {
  rejectsConfig({ ...validEnv(), GRAMATTEND_TEST_MONGODB_URI: 'mongodb://127.0.0.1:27018/gramattend?directConnection=true' }, /database name must match/);
  rejectsConfig({ ...validEnv(), GRAMATTEND_TEST_MONGODB_URI: 'mongodb://127.0.0.1:27018/gramattend_test_run123?directConnection=true' }, /database name must match/);
});

test('accepts only the approved dedicated test URI', () => {
  assert.deepEqual(validateIntegrationMongoConfig(validEnv()), {
    uri: validUri,
    databaseName: 'gramattend_test_run123_worker1',
    replicaSetName: 'rs0',
  });
});

test('rejects invalid configuration before calling mongoose.connect', async () => {
  let connectCalls = 0;
  const fakeMongoose = { connect: async () => { connectCalls += 1; } };
  await assert.rejects(connectIntegrationMongo(fakeMongoose, {
    NODE_ENV: 'test',
    MONGODB_URI: validUri,
  }), /GRAMATTEND_TEST_MONGODB_URI is required/);
  assert.equal(connectCalls, 0);
});
