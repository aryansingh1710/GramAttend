const assert = require('node:assert/strict');
const { afterEach, test } = require('node:test');
const express = require('express');
const authRoutes = require('../src/routes/authRoutes');
const loginRateLimiter = require('../src/middleware/loginRateLimiter');

let nextTestIp = 10;
const activeServers = new Set();

function createTestServer(loginHandler) {
  const app = express();
  const testIp = `203.0.113.${nextTestIp++}`;

  app.use(express.json());
  app.use((req, _res, next) => {
    Object.defineProperty(req, 'ip', { configurable: true, value: testIp });
    next();
  });
  app.post('/login', loginRateLimiter, loginHandler);
  app.get('/other', (_req, res) => res.status(200).json({ status: 'success' }));

  const server = app.listen(0, '127.0.0.1');
  activeServers.add(server);
  return new Promise((resolve, reject) => {
    server.once('listening', () => {
      resolve({ server, url: `http://127.0.0.1:${server.address().port}` });
    });
    server.once('error', reject);
  });
}

async function closeServer(server) {
  if (!server?.listening) return;
  await new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  });
  activeServers.delete(server);
}

async function postLogin(url, body = {}) {
  return fetch(`${url}/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

afterEach(async () => {
  await Promise.all(Array.from(activeServers, closeServer));
});

test('limits login to five failed attempts and returns standard headers with HTTP 429', async () => {
  const { url } = await createTestServer((_req, res) =>
    res.status(401).json({ status: 'error', message: 'Invalid credentials.' })
  );

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const response = await postLogin(url);
    assert.equal(response.status, 401);
    assert.ok(response.headers.get('ratelimit-limit'));
    assert.ok(response.headers.get('ratelimit-policy'));
    assert.equal(response.headers.get('x-ratelimit-limit'), null);
    assert.equal(response.headers.get('x-ratelimit-remaining'), null);
  }

  const limited = await postLogin(url);
  assert.equal(limited.status, 429);
  assert.equal((await limited.json()).message, 'Too many login attempts. Please try again later.');
  assert.ok(limited.headers.get('ratelimit-limit'));
  assert.ok(limited.headers.get('ratelimit-policy'));
});

test('successful login responses do not consume the failed-attempt allowance', async () => {
  const { url } = await createTestServer((req, res) => {
    if (req.body.success === true) {
      return res.status(200).json({ status: 'success' });
    }
    return res.status(401).json({ status: 'error' });
  });

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const success = await postLogin(url, { success: true });
    assert.equal(success.status, 200);
  }

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const failure = await postLogin(url);
    assert.equal(failure.status, 401);
  }

  assert.equal((await postLogin(url)).status, 429);
});

test('is attached only to POST /login in the auth router', () => {
  const routes = authRoutes.stack.filter((layer) => layer.route);
  const loginRoute = routes.find((layer) => layer.route.path === '/login');

  assert.ok(loginRoute);
  assert.equal(loginRoute.route.methods.post, true);
  assert.equal(loginRoute.route.stack[0].handle, loginRateLimiter);

  for (const layer of routes.filter((route) => route !== loginRoute)) {
    assert.equal(
      layer.route.stack.some((handler) => handler.handle === loginRateLimiter),
      false,
      `Rate limiter must not apply to ${Object.keys(layer.route.methods).join(',')} ${layer.route.path}`
    );
  }
});
