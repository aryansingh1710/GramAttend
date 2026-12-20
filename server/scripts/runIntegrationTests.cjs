'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { validateIntegrationMongoConfig } = require('./integrationMongoBootstrap');

function main() {
  let config;
  try {
    config = validateIntegrationMongoConfig(process.env);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
    return;
  }

  const serverRoot = path.resolve(__dirname, '..');
  const suiteDirectory = path.join(serverRoot, 'integration-tests');
  let suites = [];
  try {
    suites = fs.readdirSync(suiteDirectory)
      .filter((name) => name.endsWith('.integration.cjs'))
      .sort()
      .map((name) => path.join(suiteDirectory, name));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }

  if (suites.length === 0) {
    console.error('No *.integration.cjs suites exist yet; no MongoDB tests were started.');
    process.exitCode = 2;
    return;
  }

  const match = /^gramattend_test_([a-z0-9]+)_([a-z0-9]+)$/.exec(config.databaseName);
  let failed = false;
  for (const [index, suite] of suites.entries()) {
    // Every suite gets a fresh database because the harness intentionally refuses
    // to import models into a database that is not empty. Never reuse or clear one.
    const databaseName = `gramattend_test_${match[1]}_${match[2]}${(index + 1).toString(36)}`;
    const suiteEnv = {
      ...process.env,
      GRAMATTEND_TEST_MONGODB_URI: config.uri.replace(`/${config.databaseName}?`, `/${databaseName}?`),
    };
    console.log(`Running ${path.basename(suite)} against ${databaseName}.`);
    const result = spawnSync(process.execPath, ['--test', suite], {
      cwd: serverRoot,
      env: suiteEnv,
      stdio: 'inherit',
    });
    if (result.error) {
      console.error(`Unable to start isolated integration suite ${path.basename(suite)}.`);
      failed = true;
    } else if (result.status !== 0) {
      failed = true;
    }
  }
  process.exitCode = failed ? 1 : 0;
}

if (require.main === module) main();

module.exports = { main };
