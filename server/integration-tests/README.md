# Real MongoDB integration tests

Integration suites belong here and must use the `*.integration.cjs` suffix. They run only in the separate `npm run test:integration` child process and are not part of ordinary `npm test` discovery.

Use `test-support/mongoIntegrationHarness.cjs` before importing `src/app.js`. The harness validates the dedicated test URI, checks the database is empty, verifies the `rs0` primary, initializes models, suppresses the outbox drain and email providers, and tracks cleanup by exact `_id` only. Do not import `server.js`, call `dropDatabase()`, or broadly delete collections.

No business-flow integration tests are included in this step.
