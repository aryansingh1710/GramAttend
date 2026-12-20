'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { startMongoIntegrationHarness } = require('../test-support/mongoIntegrationHarness.cjs');

test('real MongoDB harness initializes safely and serves the health endpoint', async (t) => {
  const harness = await startMongoIntegrationHarness();
  t.after(async () => {
    await harness.close();
    assert.equal(mongoose.connection.readyState, 0, 'Mongoose connection should be closed');
    await assert.rejects(fetch(`${harness.baseUrl}/api/health`), 'HTTP server should be closed');
  });

  assert.match(harness.config.databaseName, /^gramattend_test_[a-z0-9]+_[a-z0-9]+$/);
  assert.equal(harness.config.uri.includes('@'), false, 'test URI must not contain credentials');
  assert.equal(harness.hello.setName, 'rs0');
  assert.equal(harness.hello.isWritablePrimary, true);
  assert.deepEqual(Object.keys(harness.models).sort(), [
    'ApplicantAuthorization', 'Attendance', 'Class', 'EmailOutbox', 'ParentChild',
    'School', 'SchoolApplication', 'Student', 'User',
  ]);

  const response = await harness.request('/api/health');
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.status, 'ok');
  assert.equal(body.api, 'healthy');
  assert.deepEqual(body.database, { status: 'connected', connected: true });
});
