const { after, afterEach, before, test } = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const app = require('../src/app');
const User = require('../src/models/User');
const School = require('../src/models/School');
const { hashPassword } = require('../src/utils/password');

const originalFindById = User.findById;
const originalFindOne = User.findOne;
const originalFindOneAndUpdate = User.findOneAndUpdate;
const originalSchoolFindById = School.findById;
const originalJwtSecret = process.env.JWT_SECRET;
const testSecret = 'test-only-auth-logout-secret-at-least-32-bytes-long';
const password = 'LogoutTestAa1!Password';

let server;
let baseUrl;
let users = [];
let updateCalls = 0;

function allowApprovedSchools() {
  School.findById = () => ({ select() { return this; }, lean: async () => ({ approvalStatus: 'APPROVED' }) });
}

function makeQuery(resolve) {
  return {
    select() {
      return this;
    },
    then(onFulfilled, onRejected) {
      return Promise.resolve().then(resolve).then(onFulfilled, onRejected);
    },
  };
}

function setupDatabase(records) {
  allowApprovedSchools();
  users = records;
  updateCalls = 0;

  User.findById = (id) => makeQuery(() => {
    const user = users.find((record) => record._id.toString() === id.toString());
    return user ? { ...user } : null;
  });

  User.findOne = (filter) => makeQuery(() =>
    users.find((record) => Object.entries(filter).every(([key, value]) => {
      const actual = record[key];
      if (actual && typeof actual.toString === 'function') {
        return actual.toString() === value.toString();
      }
      return actual === value;
    })) || null
  );

  User.findOneAndUpdate = (filter, update) => makeQuery(() => {
    updateCalls += 1;
    const user = users.find((record) =>
      record._id.toString() === filter._id.toString() &&
      record.isActive === filter.isActive
    );
    if (!user) return null;

    for (const [field, amount] of Object.entries(update.$inc || {})) {
      if (user[field] === undefined) {
        user[field] = amount;
      } else if (typeof user[field] !== 'number' || !Number.isFinite(user[field])) {
        throw new TypeError('Simulated MongoDB $inc type error.');
      } else {
        user[field] += amount;
      }
    }
    return user;
  });
}

function tokenFor(user, version = user.tokenVersion ?? 0) {
  return jwt.sign(
    { id: user._id.toString(), tokenVersion: version },
    testSecret,
    { algorithm: 'HS256' }
  );
}

async function request(method, path, token, body) {
  const headers = token ? { Authorization: `Bearer ${token}` } : {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  return requestWithHeaders(method, path, headers, body);
}

async function requestWithHeaders(method, path, headers, body) {
  const requestHeaders = { ...headers };
  if (body !== undefined) requestHeaders['Content-Type'] = 'application/json';
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: requestHeaders,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}

async function makeAdmin(overrides = {}) {
  return {
    _id: new mongoose.Types.ObjectId(),
    name: 'Logout Test Admin',
    email: 'logout-admin@example.com',
    phone: '+14155550123',
    password: await hashPassword(password),
    role: 'ADMIN',
    schoolId: new mongoose.Types.ObjectId(),
    assignedClasses: [],
    isActive: true,
    mustChangePassword: false,
    tokenVersion: 0,
    ...overrides,
  };
}

before(async () => {
  process.env.JWT_SECRET = testSecret;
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
  User.findById = originalFindById;
  User.findOne = originalFindOne;
  User.findOneAndUpdate = originalFindOneAndUpdate;
  School.findById = originalSchoolFindById;
  if (originalJwtSecret === undefined) {
    delete process.env.JWT_SECRET;
  } else {
    process.env.JWT_SECRET = originalJwtSecret;
  }
});

afterEach(() => {
  User.findById = originalFindById;
  User.findOne = originalFindOne;
  User.findOneAndUpdate = originalFindOneAndUpdate;
  allowApprovedSchools();
});

test('logout increments tokenVersion once, rejects the old JWT, and permits a fresh login', async () => {
  const admin = await makeAdmin();
  setupDatabase([admin]);
  const oldToken = tokenFor(admin);

  const logout = await request('POST', '/api/auth/logout', oldToken, {
    id: 'client-supplied-id-is-ignored',
    role: 'SUPER_ADMIN',
  });
  assert.equal(logout.status, 200);
  assert.equal(admin.tokenVersion, 1);
  assert.equal(updateCalls, 1);

  const oldTokenResponse = await request('GET', '/api/auth/me', oldToken);
  assert.equal(oldTokenResponse.status, 401);

  const freshLogin = await request('POST', '/api/auth/login', undefined, {
    email: admin.email,
    password,
  });
  assert.equal(freshLogin.status, 200);
  assert.equal(jwt.verify(freshLogin.body.token, testSecret).tokenVersion, 1);
  const freshTokenResponse = await request(
    'GET',
    '/api/auth/me',
    freshLogin.body.token
  );
  assert.equal(freshTokenResponse.status, 200);
});

test('school approval middleware blocks pending schools, allows legacy records, and leaves Super Admin platform access intact', async () => {
  const admin = await makeAdmin();
  setupDatabase([admin]);
  let schoolRow = { approvalStatus: 'PENDING' };
  School.findById = (id) => ({ select() { return this; }, lean: async () => id.toString() === admin.schoolId.toString() ? schoolRow : null });
  const pending = await request('GET', '/api/auth/me', tokenFor(admin));
  assert.equal(pending.status, 403);
  assert.equal(pending.body.code, 'SCHOOL_ACCESS_BLOCKED');

  schoolRow = {};
  const legacy = await request('GET', '/api/auth/me', tokenFor(admin));
  assert.equal(legacy.status, 200);

  const superAdmin = await makeAdmin({ role: 'SUPER_ADMIN', schoolId: undefined });
  setupDatabase([superAdmin]);
  School.findById = () => { throw new Error('Super Admin must not need school lookup'); };
  const platform = await request('GET', '/api/auth/me', tokenFor(superAdmin));
  assert.equal(platform.status, 200);
});

test('inactive unactivated initial admins cannot log in or use a signed JWT', async () => {
  for (const state of [
    { isActive: false, isActivated: false },
    { isActive: true, isActivated: false }, // legacy in-flight application
  ]) {
    const admin = await makeAdmin(state);
    setupDatabase([admin]);

    const login = await request('POST', '/api/auth/login', undefined, { email: admin.email, password });
    assert.equal(login.status, 401);
    assert.equal(Object.hasOwn(login.body, 'token'), false);

    const protectedResponse = await request('GET', '/api/auth/me', tokenFor(admin));
    assert.equal(protectedResponse.status, 401);
    assert.equal(updateCalls, 0);
  }
});

test('deactivated Parent JWT is rejected before Parent APIs run', async () => {
  const parent = await makeAdmin({ role: 'PARENT' });
  setupDatabase([parent]);
  parent.isActive = false;
  const response = await request('GET', '/api/parents/children', tokenFor(parent));
  assert.equal(response.status, 401);
  assert.equal(response.body.status, 'error');
});

test('Parent can log in but is blocked from Parent APIs until the forced password change', async () => {
  const parent = await makeAdmin({ role: 'PARENT', mustChangePassword: true });
  setupDatabase([parent]);
  const login = await request('POST', '/api/auth/login', undefined, { email: parent.email, password });
  assert.equal(login.status, 200);
  assert.equal(login.body.user.mustChangePassword, true);
  const restricted = await request('GET', '/api/parents/children', login.body.token);
  assert.equal(restricted.status, 403);
  assert.equal(restricted.body.code, 'PASSWORD_CHANGE_REQUIRED');
});

test('School Admin cannot access Super Admin application review APIs directly', async () => {
  const admin = await makeAdmin();
  setupDatabase([admin]);
  const response = await request('GET', '/api/super-admin/applications', tokenFor(admin));
  assert.equal(response.status, 403);
});

test('missing tokenVersion logs in as version zero and logout initializes it to one', async () => {
  const admin = await makeAdmin({ tokenVersion: undefined });
  setupDatabase([admin]);

  const login = await request('POST', '/api/auth/login', undefined, {
    email: admin.email,
    password,
  });
  assert.equal(login.status, 200);
  assert.equal(jwt.verify(login.body.token, testSecret).tokenVersion, 0);

  const logout = await request('POST', '/api/auth/logout', login.body.token);
  assert.equal(logout.status, 200);
  assert.equal(admin.tokenVersion, 1);
  assert.equal((await request('GET', '/api/auth/me', login.body.token)).status, 401);
});

test('missing, invalid, and stale JWTs return 401 without incrementing tokenVersion', async () => {
  const admin = await makeAdmin();
  setupDatabase([admin]);

  const missing = await request('POST', '/api/auth/logout');
  const invalid = await request('POST', '/api/auth/logout', 'not-a-valid-jwt');
  const stale = await request('POST', '/api/auth/logout', tokenFor(admin, 3));

  assert.equal(missing.status, 401);
  assert.equal(invalid.status, 401);
  assert.equal(stale.status, 401);
  assert.equal(admin.tokenVersion, 0);
  assert.equal(updateCalls, 0);
});

test('expired JWT returns 401 without attempting the tokenVersion update', async () => {
  const admin = await makeAdmin();
  setupDatabase([admin]);
  const expiredToken = jwt.sign(
    { id: admin._id.toString(), tokenVersion: 0 },
    testSecret,
    { algorithm: 'HS256', expiresIn: -1 }
  );

  const response = await request('POST', '/api/auth/logout', expiredToken);

  assert.equal(response.status, 401);
  assert.equal(admin.tokenVersion, 0);
  assert.equal(updateCalls, 0);
});

test('malformed Authorization headers return 401 without attempting an update', async () => {
  const admin = await makeAdmin();
  setupDatabase([admin]);
  const headers = [
    { Authorization: 'not-a-bearer-token' },
    { Authorization: 'Bearer ' },
    { Authorization: 'Bearer\tmalformed-token' },
  ];

  for (const authHeaders of headers) {
    const response = await requestWithHeaders(
      'POST',
      '/api/auth/logout',
      authHeaders
    );
    assert.equal(response.status, 401);
  }
  assert.equal(admin.tokenVersion, 0);
  assert.equal(updateCalls, 0);
});

test('database update failures return a safe 500 and never report success', async () => {
  const admin = await makeAdmin();
  setupDatabase([admin]);
  User.findOneAndUpdate = () => makeQuery(() => {
    throw new Error('Sensitive simulated database details.');
  });

  const response = await request('POST', '/api/auth/logout', tokenFor(admin));

  assert.equal(response.status, 500);
  assert.deepEqual(response.body, {
    status: 'error',
    message: 'Unable to complete logout.',
  });
  assert.doesNotMatch(JSON.stringify(response.body), /Sensitive|database details/i);
  assert.equal(admin.tokenVersion, 0);
});

test('concurrent logout updates do not lose atomic increments', async () => {
  const admin = await makeAdmin();
  setupDatabase([admin]);

  let authReads = 0;
  let releaseAuthReads;
  const bothAuthReadsReady = new Promise((resolve) => {
    releaseAuthReads = resolve;
  });
  User.findById = (id) => {
    const snapshot = { ...users.find((record) => record._id.toString() === id.toString()) };
    return makeQuery(async () => {
      authReads += 1;
      if (authReads === 2) releaseAuthReads();
      await bothAuthReadsReady;
      return snapshot;
    });
  };

  const token = tokenFor(admin);
  const [first, second] = await Promise.all([
    request('POST', '/api/auth/logout', token),
    request('POST', '/api/auth/logout', token),
  ]);

  assert.equal(first.status, 200);
  assert.equal(second.status, 200);
  assert.equal(admin.tokenVersion, 2);
  assert.equal(updateCalls, 2);
});

test('mustChangePassword users can log out but remain blocked on protected routes', async () => {
  const admin = await makeAdmin({ mustChangePassword: true });
  setupDatabase([admin]);
  const token = tokenFor(admin);

  assert.equal((await request('GET', '/api/auth/me', token)).status, 403);
  const logout = await request('POST', '/api/auth/logout', token);
  assert.equal(logout.status, 200);
  assert.equal(admin.tokenVersion, 1);

  const freshLogin = await request('POST', '/api/auth/login', undefined, {
    email: admin.email,
    password,
  });
  assert.equal(freshLogin.status, 200);
  assert.equal(jwt.verify(freshLogin.body.token, testSecret).tokenVersion, 1);
  assert.equal(
    (await request('GET', '/api/auth/me', freshLogin.body.token)).status,
    403
  );
});

test('inactive or deleted users cannot receive logout success', async () => {
  const admin = await makeAdmin();
  setupDatabase([admin]);
  User.findOneAndUpdate = () => makeQuery(() => null);

  const response = await request('POST', '/api/auth/logout', tokenFor(admin));

  assert.equal(response.status, 401);
  assert.notEqual(response.body.status, 'success');
});

test('invalid stored tokenVersion values are not reset by logout', async () => {
  const admin = await makeAdmin({ tokenVersion: null });
  setupDatabase([admin]);

  const response = await request('POST', '/api/auth/logout', tokenFor(admin, 0));

  assert.equal(response.status, 401);
  assert.equal(admin.tokenVersion, null);
  assert.equal(updateCalls, 0);
});

test('nonnumeric stored tokenVersion values are rejected before attempting an update', async () => {
  for (const invalidVersion of ['1', NaN, Infinity, {}]) {
    const admin = await makeAdmin({ tokenVersion: invalidVersion });
    setupDatabase([admin]);

    const response = await request('POST', '/api/auth/logout', tokenFor(admin, 0));

    assert.equal(response.status, 401);
    assert.equal(admin.tokenVersion, invalidVersion);
    assert.equal(updateCalls, 0);
  }
});

test('MongoDB-style $inc type failure returns a safe 500 without resetting the invalid value', async () => {
  const admin = await makeAdmin();
  setupDatabase([admin]);

  // Authentication sees a valid version, then the simulated stored value becomes
  // invalid before the atomic update, exercising the controller's update failure path.
  User.findById = () => makeQuery(() => ({ ...admin, tokenVersion: 0 }));
  User.findOneAndUpdate = (filter, update) => makeQuery(() => {
    updateCalls += 1;
    assert.equal(filter._id.toString(), admin._id.toString());
    assert.deepEqual(update, { $inc: { tokenVersion: 1 } });
    admin.tokenVersion = null;
    throw Object.assign(
      new Error('Cannot apply $inc to a value of non-numeric type.'),
      { code: 14, codeName: 'TypeMismatch' }
    );
  });

  const response = await request('POST', '/api/auth/logout', tokenFor(admin, 0));

  assert.equal(response.status, 500);
  assert.deepEqual(response.body, {
    status: 'error',
    message: 'Unable to complete logout.',
  });
  assert.equal(admin.tokenVersion, null);
  assert.equal(updateCalls, 1);
});
