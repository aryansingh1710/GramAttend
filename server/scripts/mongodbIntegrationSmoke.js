'use strict';

const mongoose = require('mongoose');
const { connectIntegrationMongo, APPROVED_REPLICA_SET } = require('./integrationMongoBootstrap');

async function main() {
  let connected = false;
  let phase = 'configuration and connection';
  try {
    const config = await connectIntegrationMongo(mongoose);
    connected = true;

    phase = 'ping';
    const admin = mongoose.connection.db.admin();
    await admin.command({ ping: 1 });
    phase = 'replica-set primary check';
    const hello = await admin.command({ hello: 1 });
    if (hello.setName !== APPROVED_REPLICA_SET || hello.isWritablePrimary !== true) {
      throw new Error('MongoDB did not report the approved writable replica-set primary.');
    }

    phase = 'empty-database safety check';
    const collectionsBeforeInitialization = await mongoose.connection.db
      .listCollections({}, { nameOnly: true }).toArray();
    if (collectionsBeforeInitialization.length !== 0) {
      throw new Error('The dedicated test database is not empty; refusing to initialize indexes.');
    }

    phase = 'model initialization';
    const models = [
      require('../src/models/School'),
      require('../src/models/User'),
      require('../src/models/SchoolApplication'),
      require('../src/models/ApplicantAuthorization'),
      require('../src/models/EmailOutbox'),
    ];

    await Promise.all(models.map((model) => model.init()));

    phase = 'actual index inspection';
    const actualIndexes = [];
    for (const model of models) {
      const indexes = await model.collection.listIndexes().toArray();
      for (const index of indexes) {
        actualIndexes.push({
          collection: model.collection.collectionName,
          name: index.name,
          key: index.key,
          unique: index.unique === true || index.name === '_id_',
          sparse: index.sparse === true,
          partialFilterExpression: index.partialFilterExpression || null,
        });
      }
    }

    console.log(JSON.stringify({
      status: 'ok',
      database: config.databaseName,
      replicaSet: hello.setName,
      writablePrimary: hello.isWritablePrimary,
      indexes: actualIndexes,
    }, null, 2));
  } catch (error) {
    const code = typeof error?.code === 'string' && /^[A-Z0-9_]+$/.test(error.code)
      ? error.code : 'SMOKE_CHECK_FAILED';
    if (code === 'UNSAFE_TEST_MONGODB_CONFIGURATION') {
      // These messages are fixed validation text and never include the supplied URI.
      console.error(error.message);
    } else {
      const errorName = typeof error?.name === 'string' && /^[A-Za-z0-9]+Error$/.test(error.name)
        ? error.name : 'Error';
      const driverCode = (typeof error?.code === 'string' && /^[A-Z0-9_]+$/.test(error.code)) ||
        (Number.isInteger(error?.code) ? String(error.code) : null);
      console.error(`MongoDB integration smoke failed during ${phase} (${errorName}${driverCode ? `:${driverCode}` : ''}). Connection details are suppressed.`);
    }
    process.exitCode = 1;
  } finally {
    if (connected || mongoose.connection.readyState !== 0) {
      await mongoose.disconnect().catch(() => {});
    }
  }
}

if (require.main === module) void main();

module.exports = { main };
