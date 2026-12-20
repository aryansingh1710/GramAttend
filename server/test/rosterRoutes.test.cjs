const { after, afterEach, before, test } = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const app = require('../src/app');
const User = require('../src/models/User');
const School = require('../src/models/School');
const Class = require('../src/models/Class');
const Student = require('../src/models/Student');
const Attendance = require('../src/models/Attendance');

const originalFindById = User.findById;
const originalSchoolFindById = School.findById;
const originalClassFind = Class.find;
const originalClassFindOne = Class.findOne;
const originalClassCreate = Class.create;
const originalClassFindOneAndUpdate = Class.findOneAndUpdate;
const originalStudentFind = Student.find;
const originalStudentFindOne = Student.findOne;
const originalStudentCreate = Student.create;
const originalStudentFindOneAndUpdate = Student.findOneAndUpdate;
const originalStudentUpdateMany = Student.updateMany;
const originalStudentDeleteMany = Student.deleteMany;
const originalAttendanceUpdateMany = Attendance.updateMany;
const originalAttendanceDeleteMany = Attendance.deleteMany;
const originalJwtSecret = process.env.JWT_SECRET;
const secret = 'test-only-roster-routes-jwt-secret-32-bytes';
const schoolA = new mongoose.Types.ObjectId();
const schoolB = new mongoose.Types.ObjectId();
const classA = new mongoose.Types.ObjectId();
const classAInactive = new mongoose.Types.ObjectId();
const classB = new mongoose.Types.ObjectId();
const classStudentInactive = new mongoose.Types.ObjectId();
const userId = new mongoose.Types.ObjectId();

const classes = [
  { _id: classA, schoolId: schoolA, name: 'Grade 5', section: 'A', isActive: true },
  { _id: classAInactive, schoolId: schoolA, name: 'Grade 6', section: 'A', isActive: false },
  { _id: classB, schoolId: schoolB, name: 'Grade 5', section: 'B', isActive: true },
  {
    _id: classStudentInactive,
    schoolId: schoolA,
    name: 'Grade 7',
    section: 'A',
    isActive: false,
  },
];

const students = [
  {
    _id: new mongoose.Types.ObjectId(),
    schoolId: schoolA,
    classId: classA,
    name: 'Active student',
    rollNumber: '1',
    isActive: true,
  },
  {
    _id: new mongoose.Types.ObjectId(),
    schoolId: schoolA,
    classId: classA,
    name: 'Inactive student',
    rollNumber: '2',
    isActive: false,
  },
  {
    _id: new mongoose.Types.ObjectId(),
    schoolId: schoolA,
    classId: classAInactive,
    name: 'Student in inactive class',
    rollNumber: '3',
    isActive: true,
  },
  {
    _id: new mongoose.Types.ObjectId(),
    schoolId: schoolB,
    classId: classB,
    name: 'Cross-school student',
    rollNumber: '4',
    isActive: true,
  },
];

let server;
let baseUrl;
let activeUser;

function idString(value) {
  return value == null ? '' : value.toString();
}

function matchesFilter(record, filter) {
  for (const [field, expected] of Object.entries(filter)) {
    if (expected && Array.isArray(expected.$in)) {
      const allowed = expected.$in.map(idString);
      if (!allowed.includes(idString(record[field]))) {
        return false;
      }
    } else if (idString(record[field]) !== idString(expected)) {
      return false;
    }
  }
  return true;
}

function stubFind(model, records) {
  model.find = (filter) => ({
    select() {
      return this;
    },
    async lean() {
      return records.filter((record) => matchesFilter(record, filter));
    },
  });
}

function stubFindOne(model, records) {
  model.findOne = (filter) => ({
    select() {
      return this;
    },
    async lean() {
      return records.find((record) => matchesFilter(record, filter)) || null;
    },
  });
}

function stubStudentUpdate(implementation) {
  Student.findOneAndUpdate = (filter, updates, options) => ({
    select() {
      return this;
    },
    async lean() {
      return implementation(filter, updates, options);
    },
  });
}

function tokenFor(id = userId) {
  return jwt.sign({ id: id.toString(), tokenVersion: 0 }, secret);
}

async function get(path, token) {
  return request('GET', path, token);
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
  User.findById = originalFindById;
  School.findById = () => ({ select() { return this; }, lean: async () => ({ approvalStatus: 'APPROVED' }) });
  Class.find = originalClassFind;
  Class.findOne = originalClassFindOne;
  Class.create = originalClassCreate;
  Class.findOneAndUpdate = originalClassFindOneAndUpdate;
  Student.find = originalStudentFind;
  Student.findOne = originalStudentFindOne;
  Student.create = originalStudentCreate;
  Student.findOneAndUpdate = originalStudentFindOneAndUpdate;
  Student.updateMany = originalStudentUpdateMany;
  Student.deleteMany = originalStudentDeleteMany;
  Attendance.updateMany = originalAttendanceUpdateMany;
  Attendance.deleteMany = originalAttendanceDeleteMany;
});

function setupDatabase(user) {
  School.findById = () => ({ select() { return this; }, lean: async () => ({ approvalStatus: 'APPROVED' }) });
  activeUser = {
    _id: userId,
    isActive: true,
    ...user,
  };
  User.findById = () => ({
    select: async () => activeUser,
  });
  stubFind(Class, classes);
  stubFindOne(Class, classes);
  stubFind(Student, students);
  stubFindOne(Student, students);
}

test('missing and invalid JWTs return 401', async () => {
  const missing = await get('/api/classes');
  const missingManagement = await get('/api/classes/manage');
  const invalid = await get('/api/students', 'not-a-valid-token');
  const missingCreate = await request('POST', '/api/classes', undefined, {
    name: 'Grade 8',
    section: 'A',
  });

  assert.equal(missing.status, 401);
  assert.equal(missingManagement.status, 401);
  assert.equal(invalid.status, 401);
  assert.equal(missingCreate.status, 401);
});

test('ADMIN receives only active classes and students from their school', async () => {
  setupDatabase({ role: 'ADMIN', schoolId: schoolA.toString() });

  const classResponse = await get(
    `/api/classes?schoolId=${schoolB.toString()}`,
    tokenFor()
  );
  const studentResponse = await get(
    `/api/students?schoolId=${schoolB.toString()}`,
    tokenFor()
  );

  assert.deepEqual(classResponse, {
    status: 200,
    body: {
      status: 'success',
      classes: [{ _id: classA.toString(), name: 'Grade 5', section: 'A' }],
    },
  });
  assert.deepEqual(studentResponse, {
    status: 200,
    body: {
      status: 'success',
      students: [{
        _id: students[0]._id.toString(),
        name: 'Active student',
        rollNumber: '1',
        classId: classA.toString(),
      }],
    },
  });
});

test('ADMIN management roster includes inactive classes from only their school', async () => {
  setupDatabase({ role: 'ADMIN', schoolId: schoolA.toString() });

  const response = await get(
    `/api/classes/manage?schoolId=${schoolB.toString()}`,
    tokenFor()
  );

  assert.equal(response.status, 200);
  assert.deepEqual(response.body, {
    status: 'success',
    classes: [
      {
        _id: classA.toString(),
        name: 'Grade 5',
        section: 'A',
        isActive: true,
      },
      {
        _id: classAInactive.toString(),
        name: 'Grade 6',
        section: 'A',
        isActive: false,
      },
      {
        _id: classStudentInactive.toString(),
        name: 'Grade 7',
        section: 'A',
        isActive: false,
      },
    ],
  });
});

test('TEACHER receives only assigned active classes and students', async () => {
  setupDatabase({
    role: 'TEACHER',
    schoolId: schoolA.toString(),
    assignedClasses: [classA, classAInactive, classB],
  });

  const classResponse = await get('/api/classes', tokenFor());
  const studentResponse = await get('/api/students', tokenFor());

  assert.deepEqual(classResponse.body.classes.map((record) => record._id), [
    classA.toString(),
  ]);
  assert.deepEqual(studentResponse.body.students.map((record) => record.name), [
    'Active student',
  ]);

  const managementResponse = await get('/api/classes/manage', tokenFor());
  assert.equal(managementResponse.status, 403);
});

test('cross-school assignments and inactive assignments cannot expose data', async () => {
  setupDatabase({
    role: 'TEACHER',
    schoolId: schoolA.toString(),
    assignedClasses: [classB, classAInactive],
  });

  const classesResponse = await get('/api/classes', tokenFor());
  const studentsResponse = await get('/api/students', tokenFor());

  assert.deepEqual(classesResponse.body, { status: 'success', classes: [] });
  assert.deepEqual(studentsResponse.body, { status: 'success', students: [] });
});

test('teacher with no valid assignments receives empty arrays', async () => {
  setupDatabase({
    role: 'TEACHER',
    schoolId: schoolA.toString(),
    assignedClasses: [],
  });

  const classesResponse = await get('/api/classes', tokenFor());
  const studentsResponse = await get('/api/students', tokenFor());

  assert.deepEqual(classesResponse.body, { status: 'success', classes: [] });
  assert.deepEqual(studentsResponse.body, { status: 'success', students: [] });
});

test('unsupported roles are rejected with 403', async () => {
  setupDatabase({ role: 'OTHER', schoolId: schoolA.toString() });

  const classesResponse = await get('/api/classes', tokenFor());
  const studentsResponse = await get('/api/students', tokenFor());

  assert.equal(classesResponse.status, 403);
  assert.equal(studentsResponse.status, 403);
});

test('empty school rosters return valid empty arrays', async () => {
  setupDatabase({ role: 'ADMIN', schoolId: new mongoose.Types.ObjectId().toString() });

  const classesResponse = await get('/api/classes', tokenFor());
  const studentsResponse = await get('/api/students', tokenFor());

  assert.deepEqual(classesResponse.body, { status: 'success', classes: [] });
  assert.deepEqual(studentsResponse.body, { status: 'success', students: [] });
});

test('ADMIN can create a class using only their authenticated school', async () => {
  setupDatabase({ role: 'ADMIN', schoolId: schoolA.toString() });
  let createdData;
  const createdId = new mongoose.Types.ObjectId();
  Class.create = async (data) => {
    createdData = data;
    return {
      _id: createdId,
      ...data,
      section: data.section.toUpperCase(),
      isActive: true,
    };
  };

  const response = await request(
    'POST',
    `/api/classes?schoolId=${schoolB.toString()}`,
    tokenFor(),
    { name: '  Grade 8  ', section: '  b ', schoolId: schoolB.toString() }
  );

  assert.equal(response.status, 201);
  assert.deepEqual(createdData, {
    name: 'Grade 8',
    section: 'B',
    schoolId: schoolA.toString(),
  });
  assert.deepEqual(response.body, {
    status: 'success',
    class: {
      _id: createdId.toString(),
      name: 'Grade 8',
      section: 'B',
      isActive: true,
    },
  });
});

test('TEACHER cannot create or modify classes', async () => {
  setupDatabase({
    role: 'TEACHER',
    schoolId: schoolA.toString(),
    assignedClasses: [classA],
  });
  let createCalled = false;
  let updateCalled = false;
  Class.create = async () => {
    createCalled = true;
  };
  Class.findOneAndUpdate = () => {
    updateCalled = true;
  };

  const createResponse = await request('POST', '/api/classes', tokenFor(), {
    name: 'Grade 8',
    section: 'A',
  });
  const updateResponse = await request(
    'PATCH',
    `/api/classes/${classA}`,
    tokenFor(),
    { name: 'Grade 8' }
  );
  const statusResponse = await request(
    'PATCH',
    `/api/classes/${classA}/status`,
    tokenFor(),
    { isActive: false }
  );

  assert.equal(createResponse.status, 403);
  assert.equal(updateResponse.status, 403);
  assert.equal(statusResponse.status, 403);
  assert.equal(createCalled, false);
  assert.equal(updateCalled, false);
});

test('class management validates required input and status types', async () => {
  setupDatabase({ role: 'ADMIN', schoolId: schoolA.toString() });
  let createCalled = false;
  let updateCalled = false;
  Class.create = async () => {
    createCalled = true;
  };
  Class.findOneAndUpdate = () => {
    updateCalled = true;
  };

  const missingFields = await request('POST', '/api/classes', tokenFor(), {
    name: '   ',
    section: 'A',
  });
  const missingUpdates = await request(
    'PATCH',
    `/api/classes/${classA}`,
    tokenFor(),
    { schoolId: schoolB.toString() }
  );
  const badName = await request(
    'PATCH',
    `/api/classes/${classA}`,
    tokenFor(),
    { name: ' ' }
  );
  const badStatus = await request(
    'PATCH',
    `/api/classes/${classA}/status`,
    tokenFor(),
    { isActive: 'false' }
  );

  assert.equal(missingFields.status, 400);
  assert.equal(missingUpdates.status, 400);
  assert.equal(badName.status, 400);
  assert.equal(badStatus.status, 400);
  assert.equal(createCalled, false);
  assert.equal(updateCalled, false);
});

test('duplicate class creation returns a safe 409 with reactivation guidance', async () => {
  setupDatabase({ role: 'ADMIN', schoolId: schoolA.toString() });
  Class.create = async () => {
    const error = new Error('E11000 duplicate key details from MongoDB');
    error.code = 11000;
    throw error;
  };

  const response = await request('POST', '/api/classes', tokenFor(), {
    name: 'Grade 5',
    section: 'A',
  });

  assert.equal(response.status, 409);
  assert.match(response.body.message, /reactivate the existing class/i);
  assert.doesNotMatch(response.body.message, /E11000|MongoDB/);
});

test('class updates are school-scoped and return 404 for another school', async () => {
  setupDatabase({ role: 'ADMIN', schoolId: schoolA.toString() });
  const queries = [];
  Class.findOneAndUpdate = (filter, updates, options) => {
    queries.push({ filter, updates, options });
    const record = classes.find((candidate) => matchesFilter(candidate, filter));
    return {
      select() {
        return this;
      },
      async lean() {
        return record ? {
          ...record,
          ...updates,
          section: updates.section || record.section,
        } : null;
      },
    };
  };

  const updateResponse = await request(
    'PATCH',
    `/api/classes/${classA}?schoolId=${schoolB.toString()}`,
    tokenFor(),
    { name: '  Grade 5B  ', section: ' b ', schoolId: schoolB.toString() }
  );
  const crossSchoolResponse = await request(
    'PATCH',
    `/api/classes/${classB}`,
    tokenFor(),
    { name: 'Attempted cross-school update' }
  );

  assert.equal(updateResponse.status, 200);
  assert.deepEqual(updateResponse.body.class, {
    _id: classA.toString(),
    name: 'Grade 5B',
    section: 'B',
    isActive: true,
  });
  assert.deepEqual(queries[0].filter, {
    _id: classA.toString(),
    schoolId: schoolA.toString(),
  });
  assert.deepEqual(queries[0].updates, { name: 'Grade 5B', section: 'B' });
  assert.deepEqual(queries[0].options, { new: true, runValidators: true });
  assert.equal(crossSchoolResponse.status, 404);
  assert.equal(queries[1].filter.schoolId, schoolA.toString());
});

test('duplicate update conflicts return 409 without database details', async () => {
  setupDatabase({ role: 'ADMIN', schoolId: schoolA.toString() });
  Class.findOneAndUpdate = () => ({
    select() {
      return this;
    },
    lean() {
      const error = new Error('E11000 duplicate key details from MongoDB');
      error.code = 11000;
      return Promise.reject(error);
    },
  });

  const response = await request(
    'PATCH',
    `/api/classes/${classA}`,
    tokenFor(),
    { name: 'Grade 6' }
  );

  assert.equal(response.status, 409);
  assert.doesNotMatch(response.body.message, /E11000|MongoDB/);
});

test('class status can be deactivated and reactivated within the school', async () => {
  setupDatabase({ role: 'ADMIN', schoolId: schoolA.toString() });
  let record = { ...classes[0] };
  const queries = [];
  let studentMutationCalls = 0;
  Student.updateMany = () => {
    studentMutationCalls += 1;
  };
  Student.deleteMany = () => {
    studentMutationCalls += 1;
  };
  Class.findOneAndUpdate = (filter, updates) => {
    queries.push({ filter, updates });
    return {
      select() {
        return this;
      },
      async lean() {
        if (!matchesFilter(record, filter)) {
          return null;
        }
        record = { ...record, ...updates };
        return record;
      },
    };
  };

  const deactivate = await request(
    'PATCH',
    `/api/classes/${classA}/status`,
    tokenFor(),
    { isActive: false }
  );
  const reactivate = await request(
    'PATCH',
    `/api/classes/${classA}/status`,
    tokenFor(),
    { isActive: true }
  );

  assert.equal(deactivate.status, 200);
  assert.equal(deactivate.body.class.isActive, false);
  assert.equal(reactivate.status, 200);
  assert.equal(reactivate.body.class.isActive, true);
  assert.deepEqual(queries.map((query) => query.updates), [
    { isActive: false },
    { isActive: true },
  ]);
  assert.ok(queries.every((query) => query.filter.schoolId === schoolA.toString()));
  assert.equal(studentMutationCalls, 0);
});

test('cross-school class status changes are school-scoped and return 404', async () => {
  setupDatabase({ role: 'ADMIN', schoolId: schoolA.toString() });
  let updateQuery;
  Class.findOneAndUpdate = (filter, update) => {
    updateQuery = { filter, update };
    return {
      select() {
        return this;
      },
      async lean() {
        return null;
      },
    };
  };

  const response = await request(
    'PATCH',
    `/api/classes/${classB}/status`,
    tokenFor(),
    { isActive: false }
  );

  assert.equal(response.status, 404);
  assert.deepEqual(updateQuery, {
    filter: {
      _id: classB.toString(),
      schoolId: schoolA.toString(),
    },
    update: { isActive: false },
  });
});

test('invalid class IDs return 400 without querying the database', async () => {
  setupDatabase({ role: 'ADMIN', schoolId: schoolA.toString() });
  let updateCalled = false;
  Class.findOneAndUpdate = () => {
    updateCalled = true;
  };

  const updateResponse = await request(
    'PATCH',
    '/api/classes/not-an-object-id',
    tokenFor(),
    { name: 'Updated name' }
  );
  const statusResponse = await request(
    'PATCH',
    '/api/classes/not-an-object-id/status',
    tokenFor(),
    { isActive: false }
  );

  assert.equal(updateResponse.status, 400);
  assert.equal(statusResponse.status, 400);
  assert.equal(updateCalled, false);
});

test('invalid authenticated school IDs are rejected before management queries', async () => {
  setupDatabase({ role: 'ADMIN', schoolId: 'not-an-object-id' });
  let queryCalls = 0;
  Class.find = () => {
    queryCalls += 1;
    return {
      select() {
        return this;
      },
      lean: async () => [],
    };
  };
  Class.create = async () => {
    queryCalls += 1;
  };
  Class.findOneAndUpdate = () => {
    queryCalls += 1;
  };

  const managementList = await get('/api/classes/manage', tokenFor());
  const create = await request('POST', '/api/classes', tokenFor(), {
    name: 'Grade 8',
    section: 'A',
  });
  const update = await request(
    'PATCH',
    `/api/classes/${classA}`,
    tokenFor(),
    { name: 'Updated class' }
  );
  const status = await request(
    'PATCH',
    `/api/classes/${classA}/status`,
    tokenFor(),
    { isActive: false }
  );

  assert.equal(managementList.status, 403);
  assert.equal(create.status, 403);
  assert.equal(update.status, 403);
  assert.equal(status.status, 403);
  assert.equal(queryCalls, 0);
});

test('unexpected class query errors are logged and hidden from clients', async () => {
  setupDatabase({ role: 'ADMIN', schoolId: schoolA.toString() });
  const databaseError = new Error('internal database connection details');
  let loggedArgs;
  const originalConsoleError = console.error;
  console.error = (...args) => {
    loggedArgs = args;
  };
  Class.find = () => ({
    select() {
      return this;
    },
    lean() {
      throw databaseError;
    },
  });

  try {
    const response = await get('/api/classes/manage', tokenFor());

    assert.equal(response.status, 500);
    assert.deepEqual(response.body, {
      status: 'error',
      message: 'Unable to retrieve classes.',
    });
    assert.equal(loggedArgs[1], databaseError);
    assert.doesNotMatch(response.body.message, /internal database connection details/);
  } finally {
    console.error = originalConsoleError;
  }
});

test('ADMIN can list active and inactive students in only their school', async () => {
  setupDatabase({ role: 'ADMIN', schoolId: schoolA.toString() });

  const response = await get(
    `/api/students/manage?schoolId=${schoolB.toString()}`,
    tokenFor()
  );

  assert.equal(response.status, 200);
  assert.deepEqual(response.body, {
    status: 'success',
    students: [students[0], students[1], students[2]].map((student) => ({
      _id: student._id.toString(),
      name: student.name,
      rollNumber: student.rollNumber,
      classId: student.classId.toString(),
      isActive: student.isActive,
    })),
  });
});

test('ADMIN can create students using an active class and authenticated school', async () => {
  setupDatabase({ role: 'ADMIN', schoolId: schoolA.toString() });
  let classFilter;
  let createdData;
  const createdId = new mongoose.Types.ObjectId();
  const findClass = Class.findOne;
  Class.findOne = (filter) => {
    classFilter = filter;
    return findClass(filter);
  };
  Student.create = async (data) => {
    createdData = data;
    return { _id: createdId, ...data, isActive: true };
  };

  const response = await request(
    'POST',
    `/api/students?schoolId=${schoolB.toString()}`,
    tokenFor(),
    {
      name: '  New student  ',
      rollNumber: '  25  ',
      classId: classA.toString(),
      schoolId: schoolB.toString(),
      isActive: false,
    }
  );

  assert.equal(response.status, 201);
  assert.deepEqual(classFilter, {
    _id: classA.toString(),
    schoolId: schoolA.toString(),
    isActive: true,
  });
  assert.deepEqual(createdData, {
    name: 'New student',
    rollNumber: '25',
    classId: classA.toString(),
    schoolId: schoolA.toString(),
  });
  assert.deepEqual(response.body.student, {
    _id: createdId.toString(),
    name: 'New student',
    rollNumber: '25',
    classId: classA.toString(),
    isActive: true,
  });
});

test('ADMIN can edit student details without overriding protected fields', async () => {
  setupDatabase({ role: 'ADMIN', schoolId: schoolA.toString() });
  let readFilter;
  let updateQuery;
  const findStudent = Student.findOne;
  Student.findOne = (filter) => {
    readFilter = filter;
    return findStudent(filter);
  };
  stubStudentUpdate((filter, updates, options) => {
    updateQuery = { filter, updates, options };
    const record = students.find((student) => matchesFilter(student, filter));
    return record ? { ...record, ...updates } : null;
  });

  const response = await request(
    'PATCH',
    `/api/students/${students[0]._id}?schoolId=${schoolB.toString()}`,
    tokenFor(),
    {
      name: '  Updated student  ',
      rollNumber: '  26 ',
      schoolId: schoolB.toString(),
      isActive: false,
    }
  );

  assert.equal(response.status, 200);
  assert.deepEqual(readFilter, {
    _id: students[0]._id.toString(),
    schoolId: schoolA.toString(),
  });
  assert.deepEqual(updateQuery, {
    filter: {
      _id: students[0]._id.toString(),
      schoolId: schoolA.toString(),
    },
    updates: { name: 'Updated student', rollNumber: '26' },
    options: { new: true, runValidators: true },
  });
  assert.equal(response.body.student.isActive, true);
  assert.equal(response.body.student.name, 'Updated student');
  assert.equal(response.body.student.rollNumber, '26');
});

test('TEACHER receives 403 for every student management route', async () => {
  setupDatabase({ role: 'TEACHER', schoolId: schoolA.toString() });
  let databaseCalls = 0;
  Student.create = async () => {
    databaseCalls += 1;
  };
  Student.findOne = () => {
    databaseCalls += 1;
  };
  Student.findOneAndUpdate = () => {
    databaseCalls += 1;
  };

  const list = await get('/api/students/manage', tokenFor());
  const create = await request('POST', '/api/students', tokenFor(), {
    name: 'Student',
    rollNumber: '1',
    classId: classA.toString(),
  });
  const update = await request(
    'PATCH',
    `/api/students/${students[0]._id}`,
    tokenFor(),
    { name: 'Updated' }
  );
  const status = await request(
    'PATCH',
    `/api/students/${students[0]._id}/status`,
    tokenFor(),
    { isActive: false }
  );

  assert.equal(list.status, 403);
  assert.equal(create.status, 403);
  assert.equal(update.status, 403);
  assert.equal(status.status, 403);
  assert.equal(databaseCalls, 0);
});

test('cross-school student reads and status updates are rejected', async () => {
  setupDatabase({ role: 'ADMIN', schoolId: schoolA.toString() });
  let readFilter;
  let updateFilter;
  const findStudent = Student.findOne;
  Student.findOne = (filter) => {
    readFilter = filter;
    return findStudent(filter);
  };
  stubStudentUpdate((filter) => {
    updateFilter = filter;
    return null;
  });

  const update = await request(
    'PATCH',
    `/api/students/${students[3]._id}`,
    tokenFor(),
    { name: 'Cross-school attempt' }
  );
  const status = await request(
    'PATCH',
    `/api/students/${students[3]._id}/status`,
    tokenFor(),
    { isActive: false }
  );

  assert.equal(update.status, 404);
  assert.deepEqual(readFilter, {
    _id: students[3]._id.toString(),
    schoolId: schoolA.toString(),
  });
  assert.equal(status.status, 404);
  assert.deepEqual(updateFilter, {
    _id: students[3]._id.toString(),
    schoolId: schoolA.toString(),
  });
});

test('cross-school and inactive classes are rejected for student assignments', async () => {
  setupDatabase({ role: 'ADMIN', schoolId: schoolA.toString() });
  const classFilters = [];
  const findClass = Class.findOne;
  Class.findOne = (filter) => {
    classFilters.push(filter);
    return findClass(filter);
  };
  let studentWrites = 0;
  Student.create = async () => {
    studentWrites += 1;
  };
  stubStudentUpdate(() => {
    studentWrites += 1;
  });

  const crossSchoolCreate = await request('POST', '/api/students', tokenFor(), {
    name: 'Student',
    rollNumber: '1',
    classId: classB.toString(),
  });
  const inactiveClassCreate = await request('POST', '/api/students', tokenFor(), {
    name: 'Student',
    rollNumber: '2',
    classId: classAInactive.toString(),
  });
  const crossSchoolReassignment = await request(
    'PATCH',
    `/api/students/${students[0]._id}`,
    tokenFor(),
    { classId: classB.toString() }
  );
  const inactiveClassReassignment = await request(
    'PATCH',
    `/api/students/${students[0]._id}`,
    tokenFor(),
    { classId: classAInactive.toString() }
  );

  assert.equal(crossSchoolCreate.status, 400);
  assert.equal(inactiveClassCreate.status, 400);
  assert.equal(crossSchoolReassignment.status, 400);
  assert.equal(inactiveClassReassignment.status, 400);
  assert.equal(studentWrites, 0);
  assert.ok(classFilters.every((filter) =>
    filter.schoolId === schoolA.toString() && filter.isActive === true
  ));
});

test('invalid student and class IDs are rejected before database access', async () => {
  setupDatabase({ role: 'ADMIN', schoolId: schoolA.toString() });
  let classLookups = 0;
  let studentReads = 0;
  let studentWrites = 0;
  Class.findOne = () => {
    classLookups += 1;
  };
  Student.findOne = () => {
    studentReads += 1;
  };
  Student.create = async () => {
    studentWrites += 1;
  };
  Student.findOneAndUpdate = () => {
    studentWrites += 1;
  };

  const invalidCreateClass = await request('POST', '/api/students', tokenFor(), {
    name: 'Student',
    rollNumber: '1',
    classId: 'not-an-object-id',
  });
  const invalidUpdateStudent = await request(
    'PATCH',
    '/api/students/not-an-object-id',
    tokenFor(),
    { name: 'Updated' }
  );
  const invalidStatusStudent = await request(
    'PATCH',
    '/api/students/not-an-object-id/status',
    tokenFor(),
    { isActive: false }
  );
  const invalidReassignmentClass = await request(
    'PATCH',
    `/api/students/${students[0]._id}`,
    tokenFor(),
    { classId: 'not-an-object-id' }
  );

  assert.equal(invalidCreateClass.status, 400);
  assert.equal(invalidUpdateStudent.status, 400);
  assert.equal(invalidStatusStudent.status, 400);
  assert.equal(invalidReassignmentClass.status, 400);
  assert.equal(classLookups, 0);
  assert.equal(studentReads, 0);
  assert.equal(studentWrites, 0);
});

test('student status can be deactivated and reactivated without changing attendance history', async () => {
  setupDatabase({ role: 'ADMIN', schoolId: schoolA.toString() });
  let record = { ...students[0] };
  const attendanceRecord = {
    studentId: students[0]._id,
    classId: classA,
    status: 'PRESENT',
  };
  const originalAttendanceRecord = { ...attendanceRecord };
  let attendanceMutationCalls = 0;
  Attendance.updateMany = () => {
    attendanceMutationCalls += 1;
  };
  Attendance.deleteMany = () => {
    attendanceMutationCalls += 1;
  };
  stubStudentUpdate((filter, updates) => {
    if (!matchesFilter(record, filter)) {
      return null;
    }
    record = { ...record, ...updates };
    return record;
  });

  const deactivate = await request(
    'PATCH',
    `/api/students/${students[0]._id}/status`,
    tokenFor(),
    { isActive: false }
  );
  const reactivate = await request(
    'PATCH',
    `/api/students/${students[0]._id}/status`,
    tokenFor(),
    { isActive: true }
  );

  assert.equal(deactivate.status, 200);
  assert.equal(deactivate.body.student.isActive, false);
  assert.equal(reactivate.status, 200);
  assert.equal(reactivate.body.student.isActive, true);
  assert.deepEqual(attendanceRecord, originalAttendanceRecord);
  assert.equal(attendanceMutationCalls, 0);
});

test('duplicate student roll numbers return a safe 409', async () => {
  setupDatabase({ role: 'ADMIN', schoolId: schoolA.toString() });
  Student.create = async () => {
    const error = new Error('E11000 internal duplicate index details');
    error.code = 11000;
    throw error;
  };

  const response = await request('POST', '/api/students', tokenFor(), {
    name: 'Duplicate student',
    rollNumber: students[0].rollNumber,
    classId: classA.toString(),
  });

  assert.equal(response.status, 409);
  assert.match(response.body.message, /already exists in this class/i);
  assert.doesNotMatch(response.body.message, /E11000|index details/);
});

test('unexpected student database errors are logged and hidden from clients', async () => {
  setupDatabase({ role: 'ADMIN', schoolId: schoolA.toString() });
  const databaseError = new Error('internal student database details');
  let loggedArgs;
  const originalConsoleError = console.error;
  console.error = (...args) => {
    loggedArgs = args;
  };
  Student.find = () => ({
    select() {
      return this;
    },
    lean() {
      throw databaseError;
    },
  });

  try {
    const response = await get('/api/students/manage', tokenFor());

    assert.equal(response.status, 500);
    assert.deepEqual(response.body, {
      status: 'error',
      message: 'Unable to retrieve students.',
    });
    assert.equal(loggedArgs[1], databaseError);
    assert.doesNotMatch(response.body.message, /internal student database details/);
  } finally {
    console.error = originalConsoleError;
  }
});
