const { after, before, test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const express = require('express');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const jwt = require('jsonwebtoken');
const User = require('../src/models/User');
const School = require('../src/models/School');
const { protect } = require('../src/middleware/authMiddleware');
const { generateToken } = require('../src/utils/token');
const { validateJwtSecret } = require('../src/config/jwtConfig');

const testSecret = 'test-only-jwt-config-secret-with-at-least-32-bytes';
const originalJwtSecret = process.env.JWT_SECRET;
const originalUserFindById = User.findById;
const originalSchoolFindById = School.findById;
const testUserId = 'jwt-config-test-user';
const testUser = {
  _id: { toString: () => testUserId },
  role: 'ADMIN',
  schoolId: 'aaaaaaaaaaaaaaaaaaaaaaaa',
  assignedClasses: [],
  mustChangePassword: false,
  tokenVersion: 0,
  isActive: true,
};

let server;
let baseUrl;

before(async () => {
  process.env.JWT_SECRET = testSecret;
  User.findById = () => ({ select: async () => testUser });
  School.findById = () => ({ select() { return this; }, lean: async () => ({ approvalStatus: 'APPROVED' }) });

  const app = express();
  app.get('/protected', protect, (req, res) => {
    res.status(200).json({ id: req.user.id });
  });
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (server) {
    await new Promise((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve()))
    );
  }

  User.findById = originalUserFindById;
  School.findById = originalSchoolFindById;
  if (originalJwtSecret === undefined) {
    delete process.env.JWT_SECRET;
  } else {
    process.env.JWT_SECRET = originalJwtSecret;
  }
});

test('rejects a missing JWT_SECRET', () => {
  assert.throws(() => validateJwtSecret({}), /JWT_SECRET/);
});

test('rejects an empty JWT_SECRET', () => {
  assert.throws(() => validateJwtSecret({ JWT_SECRET: '' }), /JWT_SECRET/);
});

test('rejects a whitespace-only JWT_SECRET', () => {
  assert.throws(() => validateJwtSecret({ JWT_SECRET: '   \t\n' }), /JWT_SECRET/);
});

test('rejects a JWT_SECRET shorter than 32 bytes', () => {
  assert.throws(
    () => validateJwtSecret({ JWT_SECRET: 'x'.repeat(31) }),
    /32 bytes/
  );
});

test('accepts a JWT_SECRET of exactly 32 bytes', () => {
  const secret = 'x'.repeat(32);
  assert.equal(validateJwtSecret({ JWT_SECRET: secret }), secret);
});

test('server startup validates JWT_SECRET before attempting database connection', () => {
  const tempCwd = fs.mkdtempSync(path.join(os.tmpdir(), 'gramattend-jwt-startup-'));
  const serverEntry = path.resolve(__dirname, '../server.js');
  const childEnv = { ...process.env, PORT: '0' };
  delete childEnv.JWT_SECRET;
  delete childEnv.MONGODB_URI;

  try {
    const child = spawnSync(process.execPath, [serverEntry], {
      cwd: tempCwd,
      env: childEnv,
      encoding: 'utf8',
      timeout: 5000,
    });
    const output = `${child.stdout || ''}\n${child.stderr || ''}`;

    assert.notEqual(child.status, 0);
    assert.match(output, /JWT_SECRET.*32 bytes/);
    assert.doesNotMatch(output, /MONGODB_URI is not set/);
    assert.doesNotMatch(output, /server listening on port/);
  } finally {
    fs.rmSync(tempCwd, { recursive: true, force: true });
  }
});

test('does not use a fallback secret when JWT_SECRET is missing', () => {
  const currentSecret = process.env.JWT_SECRET;
  delete process.env.JWT_SECRET;

  try {
    assert.throws(() => generateToken({ id: testUserId }), /JWT_SECRET/);
  } finally {
    if (currentSecret === undefined) {
      delete process.env.JWT_SECRET;
    } else {
      process.env.JWT_SECRET = currentSecret;
    }
  }
});

test('accepts a correctly signed HS256 token', async () => {
  const token = generateToken({ id: testUserId, tokenVersion: 0 });
  assert.equal(jwt.decode(token, { complete: true }).header.alg, 'HS256');
  const response = await fetch(`${baseUrl}/protected`, {
    headers: { Authorization: `Bearer ${token}` },
  });

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { id: testUserId });
});

test('rejects a correctly signed non-HS256 token', async () => {
  const token = jwt.sign(
    { id: testUserId, tokenVersion: 0 },
    testSecret,
    { algorithm: 'HS384' }
  );
  const response = await fetch(`${baseUrl}/protected`, {
    headers: { Authorization: `Bearer ${token}` },
  });

  assert.equal(response.status, 401);
  assert.equal(
    (await response.json()).message,
    'Not authorized, token invalid or expired.'
  );
});
