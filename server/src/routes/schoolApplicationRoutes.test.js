const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const router = require('./schoolApplicationRoutes');

test('public applicant email verification attempts are rate limited on the mounted API route', async () => {
  const app = express();
  app.use(express.json());
  app.use('/api/school-applications', router);
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const address = server.address();
  try {
    const responses = [];
    for (let attempt = 0; attempt < 11; attempt += 1) {
      const response = await fetch(`http://127.0.0.1:${address.port}/api/school-applications/verify-email`, {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token: 'invalid' }),
      });
      responses.push(response.status);
      await response.arrayBuffer();
    }
    assert.equal(responses.slice(0, 10).every((status) => status === 400), true);
    assert.equal(responses[10], 429);
  } finally {
    server.closeAllConnections?.();
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});
