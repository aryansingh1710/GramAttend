const {
  after,
  afterEach,
  before,
  test,
} = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const app = require('../src/app');
const User = require('../src/models/User');
const School = require('../src/models/School');
const Class = require('../src/models/Class');
const { comparePassword, hashPassword } = require('../src/utils/password');

const originalUserFind = User.find;
const originalUserFindById = User.findById;
const originalUserFindOne = User.findOne;
const originalUserCreate = User.create;
const originalUserFindOneAndUpdate = User.findOneAndUpdate;
const originalSchoolFindById = School.findById;
const originalClassFind = Class.find;
const originalJwtSecret = process.env.JWT_SECRET;
const secret = 'test-only-teacher-routes-jwt-secret-32-bytes';
const schoolA = new mongoose.Types.ObjectId();
const schoolB = new mongoose.Types.ObjectId();
const adminId = new mongoose.Types.ObjectId();
const teacherId = new mongoose.Types.ObjectId();
const otherTeacherId = new mongoose.Types.ObjectId();
const classA = new mongoose.Types.ObjectId();
const classA2 = new mongoose.Types.ObjectId();
const inactiveClass = new mongoose.Types.ObjectId();
const classB = new mongoose.Types.ObjectId();

const classRecords = [
  { _id: classA, schoolId: schoolA, name: 'Grade 5', section: 'A', isActive: true },
  { _id: classA2, schoolId: schoolA, name: 'Grade 6', section: 'B', isActive: true },
  { _id: inactiveClass, schoolId: schoolA, name: 'Grade 4', section: 'C', isActive: false },
  { _id: classB, schoolId: schoolB, name: 'Grade 5', section: 'D', isActive: true },
];

let server;
let baseUrl;
let users = [];

function idString(value) {
  return value == null ? '' : value.toString();
}

function matchesFilter(record, filter) {
  return Object.entries(filter).every(([field, expected]) => {
    if (field === '$or') {
      return expected.some((clause) => matchesFilter(record, clause));
    }
    if (field === '$expr') {
      const values = expected.$or.map((clause) => {
        const and = clause.$and;
        return and.every((comparison) => {
          const [left, right] = comparison.$ne;
          const value = typeof left === 'string' && left.startsWith('$')
            ? record[left.slice(1)]
            : left;
          return value !== null && value !== undefined && value !== right;
        });
      });
      return values.some(Boolean);
    }
    if (expected && Array.isArray(expected.$in)) {
      return expected.$in.some(
        (value) => idString(value) === idString(record[field])
      );
    }
    if (expected && typeof expected === 'object' &&
      Object.prototype.hasOwnProperty.call(expected, '$exists')) {
      return Object.prototype.hasOwnProperty.call(record, field) === expected.$exists;
    }
    return idString(record[field]) === idString(expected);
  });
}

function projectRecord(record, selection) {
  if (!record || !selection) {
    return record && { ...record };
  }
  if (selection.startsWith('-')) {
    const result = { ...record };
    for (const field of selection.split(/\s+/)) {
      if (field.startsWith('-')) {
        delete result[field.slice(1)];
      }
    }
    return result;
  }
  if (selection.startsWith('+')) {
    return { ...record };
  }
  const result = { _id: record._id };
  for (const field of selection.split(/\s+/)) {
    if (Object.prototype.hasOwnProperty.call(record, field)) {
      result[field] = record[field];
    }
  }
  return result;
}

function makeQuery(resolve) {
  let selection = '';
  const query = {
    select(value) {
      selection = value;
      return this;
    },
    lean() {
      return Promise.resolve(resolve()).then((result) =>
        Array.isArray(result)
          ? result.map((record) => projectRecord(record, selection))
          : projectRecord(result, selection)
      );
    },
    then(onFulfilled, onRejected) {
      return Promise.resolve(resolve())
        .then((result) =>
          Array.isArray(result)
            ? result.map((record) => projectRecord(record, selection))
            : projectRecord(result, selection)
        )
        .then(onFulfilled, onRejected);
    },
  };
  return query;
}

function setupDatabase(records) {
  School.findById = () => ({ select() { return this; }, lean: async () => ({ approvalStatus: 'APPROVED' }) });
  users = records;
  User.findById = (id) =>
    makeQuery(() => users.find((record) => idString(record._id) === idString(id)));
  User.findOne = (filter) =>
    makeQuery(() => users.find((record) => matchesFilter(record, filter)));
  User.find = (filter) =>
    makeQuery(() => users.filter((record) => matchesFilter(record, filter)));
  User.create = async (data) => {
    const record = {
      _id: new mongoose.Types.ObjectId(),
      tokenVersion: 0,
      ...data,
    };
    users.push(record);
    return record;
  };
  User.findOneAndUpdate = (filter, updates) =>
    makeQuery(() => {
      const record = users.find((item) => matchesFilter(item, filter));
      if (!record) {
        return null;
      }
      if (updates.$set || updates.$unset || updates.$inc) {
        for (const [field, value] of Object.entries(updates.$set || {})) record[field] = value;
        for (const field of Object.keys(updates.$unset || {})) delete record[field];
        for (const [field, amount] of Object.entries(updates.$inc || {})) {
          record[field] = record[field] === undefined ? amount : record[field] + amount;
        }
      } else Object.assign(record, updates);
      return record;
    });
  Class.find = (filter) =>
    makeQuery(() => classRecords.filter((record) => matchesFilter(record, filter)));
}

function tokenFor(id, tokenVersion = 0) {
  return jwt.sign({ id: id.toString(), tokenVersion }, secret);
}

async function request(method, path, token, body) {
  const headers = token ? { Authorization: `Bearer ${token}` } : {};
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return {
    status: response.status,
    body: await response.json(),
  };
}

function adminRecord(overrides = {}) {
  return {
    _id: adminId,
    name: 'School Admin',
    email: 'admin@example.com',
    password: 'admin-hash',
    role: 'ADMIN',
    schoolId: schoolA,
    assignedClasses: [],
    isActive: true,
    mustChangePassword: false,
    tokenVersion: 0,
    ...overrides,
  };
}

function teacherRecord(overrides = {}) {
  return {
    _id: teacherId,
    name: 'Assigned Teacher',
    email: 'teacher@example.com',
    password: 'teacher-hash',
    role: 'TEACHER',
    schoolId: schoolA,
    assignedClasses: [classA],
    isActive: true,
    mustChangePassword: false,
    tokenVersion: 0,
    ...overrides,
  };
}

before(async () => {
  process.env.JWT_SECRET = secret;
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve()))
  );
  if (originalJwtSecret === undefined) {
    delete process.env.JWT_SECRET;
  } else {
    process.env.JWT_SECRET = originalJwtSecret;
  }
  School.findById = originalSchoolFindById;
});

afterEach(() => {
  User.find = originalUserFind;
  User.findById = originalUserFindById;
  User.findOne = originalUserFindOne;
  User.create = originalUserCreate;
  User.findOneAndUpdate = originalUserFindOneAndUpdate;
  School.findById = () => ({ select() { return this; }, lean: async () => ({ approvalStatus: 'APPROVED' }) });
  Class.find = originalClassFind;
});

test('Admin can create and list teachers without exposing password hashes', async () => {
  setupDatabase([adminRecord()]);
  const response = await request(
    'POST',
    '/api/teachers',
    tokenFor(adminId),
    {
      name: '  New Teacher  ',
      email: ' New.Teacher@Example.com ',
      assignedClasses: [classA.toString(), classA2.toString()],
      role: 'ADMIN',
      schoolId: schoolB.toString(),
      password: 'client-controlled',
      mustChangePassword: false,
      isActive: false,
    }
  );

  assert.equal(response.status, 201);
  const created = users.find((user) => user.role === 'TEACHER');
  assert.ok(created);
  assert.equal(created.name, 'New Teacher');
  assert.equal(created.email, 'new.teacher@example.com');
  assert.equal(created.schoolId.toString(), schoolA.toString());
  assert.equal(created.role, 'TEACHER');
  assert.equal(created.isActive, true);
  assert.equal(created.mustChangePassword, true);
  assert.deepEqual(
    created.assignedClasses.map(idString),
    [classA.toString(), classA2.toString()]
  );
  assert.notEqual(created.password, response.body.temporaryPassword);
  assert.match(created.password, /^\$2/);
  assert.equal(
    await comparePassword(response.body.temporaryPassword, created.password),
    true
  );
  assert.equal(response.body.teacher.password, undefined);
  assert.equal(response.body.teacher.tokenVersion, undefined);
  assert.equal(response.body.temporaryPassword.length >= 32, true);

  const list = await request('GET', '/api/teachers/manage', tokenFor(adminId));
  assert.equal(list.status, 200);
  assert.equal(list.body.teachers.length, 1);
  assert.deepEqual(list.body.teachers[0], {
    _id: created._id.toString(),
    name: 'New Teacher',
    email: 'new.teacher@example.com',
    assignedClasses: [classA.toString(), classA2.toString()],
    isActive: true,
  });
  assert.doesNotMatch(JSON.stringify(list.body), /password|mustChangePassword/i);
});

test('mustChangePassword defaults to false for existing account types', () => {
  assert.equal(User.schema.path('mustChangePassword').defaultValue, false);
  assert.equal(User.schema.path('tokenVersion').defaultValue, 0);
});

test('current token versions work while old and legacy tokens are rejected', async () => {
  const teacher = teacherRecord({ tokenVersion: 3 });
  setupDatabase([teacher]);

  const current = await request(
    'GET',
    '/api/classes',
    jwt.sign({ id: teacherId.toString(), tokenVersion: 3 }, secret)
  );
  assert.equal(current.status, 200);

  const old = await request(
    'GET',
    '/api/classes',
    jwt.sign({ id: teacherId.toString(), tokenVersion: 2 }, secret)
  );
  assert.equal(old.status, 401);

  const legacyToken = jwt.sign({ id: teacherId.toString() }, secret);
  const legacyBusinessRequest = await request(
    'GET',
    '/api/classes',
    legacyToken
  );
  const legacyPasswordChangeRequest = await request(
    'POST',
    '/api/auth/change-password',
    legacyToken,
    {
      currentPassword: 'TempAa1!Password',
      newPassword: 'StrongNew1!Password',
    }
  );
  assert.equal(legacyBusinessRequest.status, 401);
  assert.equal(legacyPasswordChangeRequest.status, 401);
});

test('existing database users without tokenVersion use version zero', async () => {
  const password = 'AdminStrong1!Password';
  const admin = adminRecord({ password: await hashPassword(password) });
  delete admin.tokenVersion;
  setupDatabase([admin]);

  const login = await request('POST', '/api/auth/login', undefined, {
    email: admin.email,
    password,
  });
  assert.equal(login.status, 200);
  assert.equal(jwt.verify(login.body.token, secret).tokenVersion, 0);

  const response = await request('GET', '/api/classes', login.body.token);
  assert.equal(response.status, 200);
});

test('legacy user without tokenVersion can change password and receives version one', async () => {
  const oldPassword = 'LegacyTemp1!Password';
  const newPassword = 'LegacyNew2!Password';
  const teacher = teacherRecord({
    password: await hashPassword(oldPassword),
    mustChangePassword: true,
  });
  delete teacher.tokenVersion;
  setupDatabase([teacher]);
  const oldToken = tokenFor(teacherId, 0);

  const changed = await request('POST', '/api/auth/change-password', oldToken, {
    currentPassword: oldPassword,
    newPassword,
  });

  assert.equal(changed.status, 200);
  assert.equal(teacher.tokenVersion, 1);
  assert.equal(teacher.mustChangePassword, false);
  assert.equal(await comparePassword(newPassword, teacher.password), true);
  assert.equal((await request('GET', '/api/classes', oldToken)).status, 401);

  const freshLogin = await request('POST', '/api/auth/login', undefined, {
    email: teacher.email,
    password: newPassword,
  });
  assert.equal(freshLogin.status, 200);
  assert.equal(jwt.verify(freshLogin.body.token, secret).tokenVersion, 1);
  assert.equal((await request('GET', '/api/classes', freshLogin.body.token)).status, 200);
});

test('numeric tokenVersion password changes increment the existing version once', async () => {
  const oldPassword = 'VersionFour1!Password';
  const newPassword = 'VersionFive2!Password';
  const teacher = teacherRecord({
    password: await hashPassword(oldPassword),
    mustChangePassword: true,
    tokenVersion: 4,
  });
  setupDatabase([teacher]);
  const oldToken = tokenFor(teacherId, 4);

  const changed = await request('POST', '/api/auth/change-password', oldToken, {
    currentPassword: oldPassword,
    newPassword,
  });

  assert.equal(changed.status, 200);
  assert.equal(teacher.tokenVersion, 5);
  assert.equal((await request('GET', '/api/classes', oldToken)).status, 401);
});

test('invalid stored tokenVersion values are not reset by password change', async () => {
  for (const invalidVersion of [null, '0', -1, 0.5, NaN, Infinity, {}]) {
    const teacher = teacherRecord({
      password: 'existing-password-hash',
      mustChangePassword: true,
      tokenVersion: invalidVersion,
    });
    setupDatabase([teacher]);
    let updateCalls = 0;
    const mockedUpdate = User.findOneAndUpdate;
    User.findOneAndUpdate = (...args) => {
      updateCalls += 1;
      return mockedUpdate(...args);
    };

    const response = await request(
      'POST',
      '/api/auth/change-password',
      tokenFor(teacherId, 0),
      {
        currentPassword: 'CurrentPassword1!',
        newPassword: 'ChangedPassword2!',
      }
    );

    assert.equal(response.status, 401);
    assert.deepEqual(teacher.tokenVersion, invalidVersion);
    assert.equal(teacher.password, 'existing-password-hash');
    assert.equal(updateCalls, 0);
  }
});

test('wrong current password does not update password or tokenVersion', async () => {
  const teacher = teacherRecord({
    password: await hashPassword('CurrentPassword1!'),
    mustChangePassword: true,
  });
  setupDatabase([teacher]);

  const response = await request(
    'POST',
    '/api/auth/change-password',
    tokenFor(teacherId),
    {
      currentPassword: 'WrongCurrentPassword1!',
      newPassword: 'NewPassword2!Strong',
    }
  );

  assert.equal(response.status, 401);
  assert.equal(teacher.tokenVersion, 0);
  assert.equal(await comparePassword('CurrentPassword1!', teacher.password), true);
});

test('teacher management requires at least one valid email or phone', async () => {
  setupDatabase([adminRecord()]);
  const response = await request('POST', '/api/teachers', tokenFor(adminId), {
    name: 'New Teacher',
    assignedClasses: [],
  });
  assert.equal(response.status, 400);
  assert.equal(users.length, 1);
});

test('teachers are rejected from every teacher-management endpoint', async () => {
  setupDatabase([teacherRecord()]);
  const token = tokenFor(teacherId);
  const unauthenticated = await request('GET', '/api/teachers/manage');
  assert.equal(unauthenticated.status, 401);
  const responses = await Promise.all([
    request('GET', '/api/teachers/manage', token),
    request('POST', '/api/teachers', token, {
      name: 'Another',
      email: 'another@example.com',
    }),
    request('PATCH', `/api/teachers/${teacherId}`, token, { name: 'Changed' }),
    request('PATCH', `/api/teachers/${teacherId}/classes`, token, {
      assignedClasses: [],
    }),
    request('PATCH', `/api/teachers/${teacherId}/status`, token, {
      isActive: false,
    }),
  ]);
  assert.deepEqual(responses.map((response) => response.status), [
    403, 403, 403, 403, 403,
  ]);
});

test('cross-school teachers are hidden and cannot be changed', async () => {
  const otherTeacher = teacherRecord({
    _id: otherTeacherId,
    name: 'Other School Teacher',
    schoolId: schoolB,
  });
  setupDatabase([adminRecord(), otherTeacher]);
  const token = tokenFor(adminId);

  const list = await request('GET', '/api/teachers/manage', token);
  assert.equal(list.status, 200);
  assert.deepEqual(list.body.teachers, []);

  const responses = await Promise.all([
    request('PATCH', `/api/teachers/${otherTeacherId}`, token, {
      name: 'Changed',
    }),
    request('PATCH', `/api/teachers/${otherTeacherId}/classes`, token, {
      assignedClasses: [classA.toString()],
    }),
    request('PATCH', `/api/teachers/${otherTeacherId}/status`, token, {
      isActive: false,
    }),
  ]);
  assert.deepEqual(responses.map((response) => response.status), [
    404, 404, 404,
  ]);
  assert.equal(otherTeacher.name, 'Other School Teacher');
  assert.equal(otherTeacher.isActive, true);
});

test('teacher details and class assignments can be updated with scoped fields', async () => {
  const teacher = teacherRecord();
  setupDatabase([adminRecord(), teacher]);
  const token = tokenFor(adminId);
  const update = await request(
    'PATCH',
    `/api/teachers/${teacherId}`,
    token,
    { name: ' Updated Teacher ', phone: '+1 (234) 567-8901' }
  );
  assert.equal(update.status, 200);
  assert.equal(update.body.teacher.name, 'Updated Teacher');
  assert.equal(update.body.teacher.phone, '+12345678901');

  const assignment = await request(
    'PATCH',
    `/api/teachers/${teacherId}/classes`,
    token,
    { assignedClasses: [classA2.toString()] }
  );
  assert.equal(assignment.status, 200);
  assert.deepEqual(assignment.body.teacher.assignedClasses, [
    classA2.toString(),
  ]);

  const protectedField = await request(
    'PATCH',
    `/api/teachers/${teacherId}`,
    token,
    { role: 'ADMIN', schoolId: schoolB.toString() }
  );
  assert.equal(protectedField.status, 400);
  assert.equal(teacher.role, 'TEACHER');
  assert.equal(teacher.schoolId.toString(), schoolA.toString());
});

test('contact PATCH supports explicit clearing, omission, validation, and partial updates', async () => {
  const token = tokenFor(adminId);
  let teacher = teacherRecord({ phone: '+12345678901' });
  setupDatabase([adminRecord(), teacher]);
  let response = await request('PATCH', `/api/teachers/${teacherId}`, token, { email: null });
  assert.equal(response.status, 200);
  assert.equal(teacher.email, undefined);
  assert.equal(teacher.phone, '+12345678901');

  teacher = teacherRecord({ email: 'teacher@example.com', phone: '+12345678901' });
  setupDatabase([adminRecord(), teacher]);
  response = await request('PATCH', `/api/teachers/${teacherId}`, token, { phone: null });
  assert.equal(response.status, 200);
  assert.equal(teacher.phone, undefined);
  assert.equal(teacher.email, 'teacher@example.com');

  for (const payload of [{ email: null, phone: null }, { email: '' }, { phone: '' }]) {
    teacher = teacherRecord({ email: 'teacher@example.com', phone: '+12345678901' });
    setupDatabase([adminRecord(), teacher]);
    response = await request('PATCH', `/api/teachers/${teacherId}`, token, payload);
    assert.equal(response.status, 400);
  }

  teacher = teacherRecord({ email: 'teacher@example.com', phone: '+12345678901' });
  setupDatabase([adminRecord(), teacher]);
  response = await request('PATCH', `/api/teachers/${teacherId}`, token, { name: 'Renamed' });
  assert.equal(response.status, 200);
  assert.equal(teacher.email, 'teacher@example.com');
  assert.equal(teacher.phone, '+12345678901');
  assert.equal(teacher.name, 'Renamed');

  response = await request('PATCH', `/api/teachers/${teacherId}`, token, { email: ' NEW@example.com ' });
  assert.equal(response.status, 200);
  assert.equal(teacher.email, 'new@example.com');
  assert.equal(teacher.phone, '+12345678901');
  response = await request('PATCH', `/api/teachers/${teacherId}`, token, { phone: '+1 (234) 567-8902' });
  assert.equal(response.status, 200);
  assert.equal(teacher.phone, '+12345678902');
});

test('missing teacher update returns 404', async () => {
  setupDatabase([adminRecord()]);
  const response = await request('PATCH', `/api/teachers/${otherTeacherId}`, tokenFor(adminId), { name: 'Missing' });
  assert.equal(response.status, 404);
});

test('concurrent contact clears preserve a contact under mocked atomic updates', async () => {
  const teacher = teacherRecord({ email: 'teacher@example.com', phone: '+12345678901' });
  setupDatabase([adminRecord(), teacher]);
  const token = tokenFor(adminId);
  const responses = await Promise.all([
    request('PATCH', `/api/teachers/${teacherId}`, token, { email: null }),
    request('PATCH', `/api/teachers/${teacherId}`, token, { phone: null }),
  ]);
  assert.equal(responses.filter((item) => item.status === 200).length, 1);
  assert.equal(responses.filter((item) => item.status === 400).length, 1);
  assert.ok(teacher.email || teacher.phone);
});

test('invalid, duplicate, inactive and cross-school class assignments are rejected', async () => {
  setupDatabase([adminRecord(), teacherRecord()]);
  const invalidAssignments = [
    ['not-an-object-id'],
    [classA.toString(), classA.toString()],
    [inactiveClass.toString()],
    [classB.toString()],
  ];

  for (const assignedClasses of invalidAssignments) {
    const response = await request(
      'POST',
      '/api/teachers',
      tokenFor(adminId),
      {
        name: 'New Teacher',
        phone: '+12345678901',
        assignedClasses,
      }
    );
    assert.equal(response.status, 400);

    const classUpdate = await request(
      'PATCH',
      `/api/teachers/${teacherId}/classes`,
      tokenFor(adminId),
      { assignedClasses }
    );
    assert.equal(classUpdate.status, 400);
  }
  assert.equal(users.length, 2);
});

test('invalid teacher IDs and invalid authenticated school IDs are rejected', async () => {
  setupDatabase([adminRecord()]);
  const invalidId = await request(
    'PATCH',
    '/api/teachers/not-an-id',
    tokenFor(adminId),
    { name: 'Updated' }
  );
  assert.equal(invalidId.status, 400);

  setupDatabase([adminRecord({ schoolId: 'invalid-school-id' })]);
  const invalidSchool = await request(
    'GET',
    '/api/teachers/manage',
    tokenFor(adminId)
  );
  assert.equal(invalidSchool.status, 403);
});

test('duplicate email or phone errors return safe 409 responses', async () => {
  setupDatabase([adminRecord()]);
  User.create = async () => {
    const error = new Error('E11000 duplicate key includes private database details');
    error.code = 11000;
    throw error;
  };

  const create = await request('POST', '/api/teachers', tokenFor(adminId), {
    name: 'New Teacher',
    email: 'new@example.com',
  });
  assert.equal(create.status, 409);
  assert.doesNotMatch(create.body.message, /E11000|database details/i);

  setupDatabase([adminRecord(), teacherRecord()]);
  User.findOneAndUpdate = () =>
    makeQuery(() => {
      const error = new Error('E11000 duplicate phone details');
      error.code = 11000;
      throw error;
    });
  const update = await request(
    'PATCH',
    `/api/teachers/${teacherId}`,
    tokenFor(adminId),
    { phone: '+12345678901' }
  );
  assert.equal(update.status, 409);
  assert.doesNotMatch(update.body.message, /E11000|details/i);
});

test('temporary-password teachers are restricted until changing their password', async () => {
  const temporaryPassword = 'TempAa1!Password';
  const teacher = teacherRecord({
    password: await hashPassword(temporaryPassword),
    mustChangePassword: true,
  });
  setupDatabase([teacher]);

  const login = await request('POST', '/api/auth/login', undefined, {
    email: teacher.email,
    password: temporaryPassword,
  });
  assert.equal(login.status, 200);
  assert.equal(login.body.user.mustChangePassword, true);
  assert.equal(login.body.user.password, undefined);
  assert.equal(login.body.user.tokenVersion, undefined);
  assert.equal(jwt.verify(login.body.token, secret).tokenVersion, 0);

  const token = login.body.token;
  const protectedRequest = await request('GET', '/api/classes', token);
  assert.equal(protectedRequest.status, 403);
  assert.equal(protectedRequest.body.code, 'PASSWORD_CHANGE_REQUIRED');
  const currentUser = await request('GET', '/api/auth/me', token);
  assert.equal(currentUser.status, 403);

  const wrongCurrent = await request(
    'POST',
    '/api/auth/change-password',
    token,
    { currentPassword: 'wrong-current', newPassword: 'StrongNew1!Password' }
  );
  assert.equal(wrongCurrent.status, 401);

  const weak = await request('POST', '/api/auth/change-password', token, {
    currentPassword: temporaryPassword,
    newPassword: 'short',
  });
  assert.equal(weak.status, 400);

  const reused = await request('POST', '/api/auth/change-password', token, {
    currentPassword: temporaryPassword,
    newPassword: temporaryPassword,
  });
  assert.equal(reused.status, 400);

  const changed = await request('POST', '/api/auth/change-password', token, {
    currentPassword: temporaryPassword,
    newPassword: 'StrongNew1!Password',
  });
  assert.equal(changed.status, 200);
  assert.equal(changed.body.user.mustChangePassword, false);
  assert.equal(changed.body.user.password, undefined);
  assert.equal(teacher.mustChangePassword, false);
  assert.equal(teacher.tokenVersion, 1);
  assert.notEqual(teacher.password, temporaryPassword);
  assert.equal(
    await comparePassword('StrongNew1!Password', teacher.password),
    true
  );

  const oldTokenAccess = await request('GET', '/api/classes', token);
  assert.equal(oldTokenAccess.status, 401);

  const freshLogin = await request('POST', '/api/auth/login', undefined, {
    email: teacher.email,
    password: 'StrongNew1!Password',
  });
  assert.equal(freshLogin.status, 200);
  assert.equal(jwt.verify(freshLogin.body.token, secret).tokenVersion, 1);
  const restoredAccess = await request(
    'GET',
    '/api/classes',
    freshLogin.body.token
  );
  assert.equal(restoredAccess.status, 200);
  assert.deepEqual(
    restoredAccess.body.classes.map((record) => record._id),
    [classA.toString()]
  );
});

test('concurrent password changes cannot both succeed with the same token', async () => {
  const temporaryPassword = 'TempAa1!Password';
  const teacher = teacherRecord({
    password: await hashPassword(temporaryPassword),
    mustChangePassword: true,
  });
  setupDatabase([teacher]);
  const token = tokenFor(teacherId);

  const responses = await Promise.all([
    request('POST', '/api/auth/change-password', token, {
      currentPassword: temporaryPassword,
      newPassword: 'FirstNew1!Password',
    }),
    request('POST', '/api/auth/change-password', token, {
      currentPassword: temporaryPassword,
      newPassword: 'SecondNew1!Password',
    }),
  ]);
  assert.equal(
    responses.filter((response) => response.status === 200).length,
    1
  );
  assert.equal(teacher.tokenVersion, 1);
});

test('Admin login and normal protected access remain unaffected', async () => {
  const password = 'AdminStrong1!Password';
  const admin = adminRecord({
    password: await hashPassword(password),
  });
  setupDatabase([admin]);

  const login = await request('POST', '/api/auth/login', undefined, {
    email: admin.email,
    password,
  });
  assert.equal(login.status, 200);
  assert.equal(login.body.user.mustChangePassword, false);
  assert.equal(login.body.user.tokenVersion, undefined);
  assert.equal(jwt.verify(login.body.token, secret).tokenVersion, 0);

  const classes = await request('GET', '/api/classes', login.body.token);
  assert.equal(classes.status, 200);
});

test('deactivated teachers cannot use an existing JWT', async () => {
  const teacher = teacherRecord();
  setupDatabase([teacher]);
  const token = tokenFor(teacherId);
  teacher.isActive = false;

  const response = await request('GET', '/api/classes', token);
  assert.equal(response.status, 401);
});

test('teacher status endpoint accepts only a boolean isActive value', async () => {
  setupDatabase([adminRecord(), teacherRecord()]);
  const invalid = await request(
    'PATCH',
    `/api/teachers/${teacherId}/status`,
    tokenFor(adminId),
    { isActive: 'false' }
  );
  assert.equal(invalid.status, 400);

  const deactivated = await request(
    'PATCH',
    `/api/teachers/${teacherId}/status`,
    tokenFor(adminId),
    { isActive: false }
  );
  assert.equal(deactivated.status, 200);
  assert.equal(deactivated.body.teacher.isActive, false);

  const reactivated = await request(
    'PATCH',
    `/api/teachers/${teacherId}/status`,
    tokenFor(adminId),
    { isActive: true }
  );
  assert.equal(reactivated.status, 200);
  assert.equal(reactivated.body.teacher.isActive, true);
});
