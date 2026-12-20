'use strict';

const crypto = require('node:crypto');
const { connectIntegrationMongo, APPROVED_REPLICA_SET } = require('../scripts/integrationMongoBootstrap');

const MODEL_MODULES = [
  '../src/models/School',
  '../src/models/User',
  '../src/models/SchoolApplication',
  '../src/models/ApplicantAuthorization',
  '../src/models/EmailOutbox',
  '../src/models/ParentChild',
  '../src/models/Student',
  '../src/models/Class',
  '../src/models/Attendance',
];

const TEST_SECRET_ENV_KEYS = ['JWT_SECRET', 'ACTIVATION_TOKEN_ENCRYPTION_KEY'];

function harnessError(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}

async function assertEmptyDatabase(db) {
  const collections = await db.listCollections({}, { nameOnly: true }).toArray();
  if (collections.length > 0) {
    const names = collections.map(({ name }) => name).filter((name) => typeof name === 'string');
    throw harnessError(
      'INTEGRATION_DATABASE_NOT_EMPTY',
      `Refusing to initialize a non-empty integration database${names.length ? ` (collections: ${names.join(', ')})` : ''}.`
    );
  }
}

async function verifyMongoTarget(mongoose, config) {
  const db = mongoose.connection.db;
  if (!db || db.databaseName !== config.databaseName) {
    throw harnessError('INTEGRATION_DATABASE_MISMATCH', 'Connected database does not match the validated integration database.');
  }

  const admin = db.admin();
  await admin.command({ ping: 1 });
  const hello = await admin.command({ hello: 1 });
  if (hello.setName !== APPROVED_REPLICA_SET || hello.isWritablePrimary !== true) {
    throw harnessError('INTEGRATION_REPLICA_SET_MISMATCH', 'MongoDB is not the approved writable rs0 primary.');
  }
  return hello;
}

function installEphemeralTestSecrets(env = process.env) {
  const previous = new Map(TEST_SECRET_ENV_KEYS.map((key) => [key, env[key]]));
  env.JWT_SECRET = crypto.randomBytes(32).toString('hex');
  env.ACTIVATION_TOKEN_ENCRYPTION_KEY = crypto.randomBytes(32).toString('hex');
  let restored = false;
  return function restoreEphemeralTestSecrets() {
    if (restored) return;
    restored = true;
    for (const key of TEST_SECRET_ENV_KEYS) {
      const value = previous.get(key);
      if (value === undefined) delete env[key];
      else env[key] = value;
    }
  };
}

function installOutboxIsolation({ requireModule = require } = {}) {
  // Patch the email exports before activationOutbox captures them, then patch its
  // drain export before app.js loads the school-application controllers.
  const activationEmail = requireModule('../src/services/activationEmail');
  const originalSendActivationEmail = activationEmail.sendActivationEmail;
  const originalSendApplicantVerificationEmail = activationEmail.sendApplicantVerificationEmail;
  let providerAttempts = 0;
  let drainAttempts = 0;

  const blockedProvider = async () => {
    providerAttempts += 1;
    throw harnessError('INTEGRATION_EMAIL_BLOCKED', 'Email providers are disabled in integration tests.');
  };
  activationEmail.sendActivationEmail = blockedProvider;
  activationEmail.sendApplicantVerificationEmail = blockedProvider;

  const activationOutbox = requireModule('../src/services/activationOutbox');
  const originalDrain = activationOutbox.drainActivationOutbox;
  activationOutbox.drainActivationOutbox = async () => {
    drainAttempts += 1;
  };

  let restored = false;
  return {
    get providerAttempts() { return providerAttempts; },
    get drainAttempts() { return drainAttempts; },
    restore() {
      if (restored) return;
      restored = true;
      activationEmail.sendActivationEmail = originalSendActivationEmail;
      activationEmail.sendApplicantVerificationEmail = originalSendApplicantVerificationEmail;
      activationOutbox.drainActivationOutbox = originalDrain;
    },
  };
}

function loadIntegrationModels(requireModule = require) {
  return MODEL_MODULES.map((modulePath) => requireModule(modulePath));
}

function listenOnLoopback(app) {
  return new Promise((resolve, reject) => {
    const server = app.listen(0, '127.0.0.1');
    const onError = (error) => reject(error);
    server.once('error', onError);
    server.once('listening', () => {
      server.removeListener('error', onError);
      resolve(server);
    });
  });
}

async function closeHttpServer(server) {
  if (!server || !server.listening) return;
  const closed = new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  });
  server.closeAllConnections?.();
  await closed;
}

async function closeResources({ server, mongoose, connected, restoreSideEffects, restoreSecrets }) {
  const failures = [];
  try { await closeHttpServer(server); }
  catch { failures.push('HTTP server close failed'); }
  try {
    if (connected || mongoose?.connection?.readyState !== 0) await mongoose.disconnect();
  } catch { failures.push('MongoDB disconnect failed'); }
  try { restoreSideEffects?.(); }
  catch { failures.push('Email/outbox isolation restore failed'); }
  try { restoreSecrets?.(); }
  catch { failures.push('Test secret restore failed'); }
  if (failures.length) throw harnessError('INTEGRATION_HARNESS_CLOSE_FAILED', failures.join('; '));
}

function createFixtureTracker({ models, mongoose }) {
  const modelByName = new Map(models.map((model) => [model.modelName, model]));
  const tracked = new Map(models.map((model) => [model.modelName, new Set()]));

  function track(model, documentOrId) {
    const modelName = model?.modelName;
    if (!modelByName.has(modelName) || modelByName.get(modelName) !== model) {
      throw harnessError('UNTRACKED_MODEL', 'Only models initialized by this harness can own fixtures.');
    }
    const id = documentOrId && typeof documentOrId === 'object' && '_id' in documentOrId
      ? documentOrId._id : documentOrId;
    if (!id || !mongoose.Types.ObjectId.isValid(id)) {
      throw harnessError('INVALID_FIXTURE_ID', 'Fixture tracking requires a valid MongoDB _id.');
    }
    tracked.get(modelName).add(String(id));
    return String(id);
  }

  async function create(model, document) {
    const created = await model.create(document);
    if (Array.isArray(created)) created.forEach((item) => track(model, item));
    else track(model, created);
    return created;
  }

  async function cleanup() {
    const failures = [];
    for (const model of [...models].reverse()) {
      const ids = [...tracked.get(model.modelName)].reverse();
      for (const id of ids) {
        try {
          await model.deleteOne({ _id: new mongoose.Types.ObjectId(id) });
          tracked.get(model.modelName).delete(id);
        } catch (error) {
          failures.push({
            model: model.modelName,
            collection: model.collection.collectionName,
            id,
            code: typeof error?.code === 'string' || Number.isInteger(error?.code) ? String(error.code) : 'CLEANUP_FAILED',
          });
        }
      }
    }
    if (failures.length) {
      const error = harnessError(
        'INTEGRATION_FIXTURE_CLEANUP_FAILED',
        `Exact-ID cleanup failed; records were preserved: ${failures.map(({ collection, id }) => `${collection}:${id}`).join(', ')}.`
      );
      error.failedRecords = failures;
      throw error;
    }
  }

  return { track, create, cleanup, tracked };
}

async function startMongoIntegrationHarness() {
  // Keep the production-facing harness fail-closed: callers cannot inject an
  // alternate URI, connector, model loader, app, or listener.
  const env = process.env;
  const mongoose = require('mongoose');
  let server;
  let connected = false;
  let restoreSecrets;
  let sideEffects;
  try {
    const config = await connectIntegrationMongo(mongoose, env);
    connected = true;
    const hello = await verifyMongoTarget(mongoose, config);
    await assertEmptyDatabase(mongoose.connection.db);

    // This must remain after the empty-database check and before app.js imports controllers.
    restoreSecrets = installEphemeralTestSecrets(env);
    sideEffects = installOutboxIsolation();
    const models = loadIntegrationModels();
    await Promise.all(models.map((model) => model.init()));

    const app = require('../src/app');
    server = await listenOnLoopback(app);
    const address = server.address();
    if (!address || typeof address === 'string') {
      throw harnessError('INTEGRATION_HTTP_LISTENER_FAILED', 'Test HTTP server did not bind to an ephemeral TCP port.');
    }

    const fixtures = createFixtureTracker({ models, mongoose });
    const baseUrl = `http://127.0.0.1:${address.port}`;
    async function request(path, init = {}) {
      const url = new URL(path, baseUrl);
      if (!path.startsWith('/') || url.origin !== baseUrl) {
        throw harnessError('INTEGRATION_HTTP_ORIGIN_REJECTED', 'Requests must target this harness HTTP server.');
      }
      const headers = new Headers(init.headers || {});
      let body = init.body;
      if (body !== undefined && body !== null && typeof body === 'object' && !(body instanceof ArrayBuffer)) {
        body = JSON.stringify(body);
        if (!headers.has('content-type')) headers.set('content-type', 'application/json');
      }
      return fetch(url, { ...init, headers, body });
    }

    let closed = false;
    async function close() {
      if (closed) return;
      closed = true;
      let cleanupError;
      try { await fixtures.cleanup(); }
      catch (error) { cleanupError = error; }
      let resourceError;
      try {
        await closeResources({
          server, mongoose, connected,
          restoreSideEffects: () => sideEffects?.restore(),
          restoreSecrets,
        });
      } catch (error) { resourceError = error; }
      if (cleanupError && resourceError) {
        const combined = harnessError('INTEGRATION_HARNESS_CLOSE_FAILED', `${cleanupError.message} ${resourceError.message}`);
        combined.failedRecords = cleanupError.failedRecords;
        throw combined;
      }
      if (cleanupError) throw cleanupError;
      if (resourceError) throw resourceError;
    }

    return {
      config,
      hello: { setName: hello.setName, isWritablePrimary: hello.isWritablePrimary },
      models: Object.fromEntries(models.map((model) => [model.modelName, model])),
      baseUrl,
      request,
      track: fixtures.track,
      createFixture: fixtures.create,
      cleanup: fixtures.cleanup,
      emailIsolation: sideEffects,
      close,
    };
  } catch (error) {
    try {
      await closeResources({
        server, mongoose, connected,
        restoreSideEffects: () => sideEffects?.restore(),
        restoreSecrets,
      });
    } catch (closeError) {
      error.harnessCloseError = closeError.message;
    }
    throw error;
  }
}

module.exports = {
  MODEL_MODULES,
  assertEmptyDatabase,
  closeHttpServer,
  closeResources,
  createFixtureTracker,
  installEphemeralTestSecrets,
  installOutboxIsolation,
  listenOnLoopback,
  loadIntegrationModels,
  startMongoIntegrationHarness,
  verifyMongoTarget,
};
