'use strict';

const APPROVED_HOST = '127.0.0.1';
const APPROVED_PORT = '27018';
const APPROVED_REPLICA_SET = 'rs0';
const DATABASE_NAME_PATTERN = /^gramattend_test_[a-z0-9]+_[a-z0-9]+$/;

function unsafeConfiguration(reason) {
  const error = new Error(`Unsafe MongoDB integration-test configuration: ${reason}.`);
  error.code = 'UNSAFE_TEST_MONGODB_CONFIGURATION';
  return error;
}

function validateIntegrationMongoConfig(env = process.env) {
  if (env.NODE_ENV !== 'test') throw unsafeConfiguration('NODE_ENV must be test');
  if (typeof env.GRAMATTEND_TEST_MONGODB_URI !== 'string' || !env.GRAMATTEND_TEST_MONGODB_URI) {
    throw unsafeConfiguration('GRAMATTEND_TEST_MONGODB_URI is required');
  }

  const uri = env.GRAMATTEND_TEST_MONGODB_URI;
  if (uri.trim() !== uri || !uri.startsWith('mongodb://')) {
    throw unsafeConfiguration('only a canonical mongodb URI is permitted');
  }

  const authority = uri.slice('mongodb://'.length).split(/[/?#]/, 1)[0];
  if (authority.includes('@')) throw unsafeConfiguration('credentials are not permitted');
  if (authority !== `${APPROVED_HOST}:${APPROVED_PORT}`) {
    throw unsafeConfiguration('only the approved local MongoDB host and port are permitted');
  }

  let parsed;
  try { parsed = new URL(uri); }
  catch { throw unsafeConfiguration('MongoDB URI is malformed'); }

  if (parsed.protocol !== 'mongodb:' || parsed.username || parsed.password || parsed.hash ||
      parsed.hostname !== APPROVED_HOST || parsed.port !== APPROVED_PORT) {
    throw unsafeConfiguration('MongoDB URI contains an unapproved authority or component');
  }

  const databaseName = parsed.pathname.slice(1);
  if (parsed.pathname !== `/${databaseName}` || !DATABASE_NAME_PATTERN.test(databaseName)) {
    throw unsafeConfiguration('database name must match gramattend_test_<runid>_<workerid>');
  }

  const parameterNames = Array.from(parsed.searchParams.keys());
  const directConnectionValues = parsed.searchParams.getAll('directConnection');
  if (parameterNames.length !== 1 || parameterNames[0] !== 'directConnection' ||
      directConnectionValues.length !== 1 || directConnectionValues[0] !== 'true') {
    throw unsafeConfiguration('directConnection=true must be the only URI option');
  }

  return { uri, databaseName, replicaSetName: APPROVED_REPLICA_SET };
}

async function connectIntegrationMongo(mongoose, env = process.env) {
  // Validate the complete target before any network connection is attempted.
  const config = validateIntegrationMongoConfig(env);
  await mongoose.connect(config.uri, { serverSelectionTimeoutMS: 5000 });
  if (mongoose.connection.db?.databaseName !== config.databaseName) {
    await mongoose.disconnect();
    throw unsafeConfiguration('connected database did not match the validated test database');
  }
  return config;
}

module.exports = {
  APPROVED_HOST,
  APPROVED_PORT,
  APPROVED_REPLICA_SET,
  DATABASE_NAME_PATTERN,
  connectIntegrationMongo,
  validateIntegrationMongoConfig,
};
