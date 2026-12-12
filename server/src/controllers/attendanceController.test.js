const test = require('node:test');
const assert = require('node:assert/strict');
const Attendance = require('../models/Attendance');
const Class = require('../models/Class');
const Student = require('../models/Student');
const { correctAttendance, getAttendanceHistory, getAttendanceReport, syncAttendance } = require('./attendanceController');

const schoolId = 'aaaaaaaaaaaaaaaaaaaaaaaa';
const classId = 'bbbbbbbbbbbbbbbbbbbbbbbb';
const studentId = 'cccccccccccccccccccccccc';
const teacherId = 'dddddddddddddddddddddddd';
const recordId = '11111111-1111-4111-8111-111111111111';

function responseRecorder() {
  return {
    statusCode: null,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
}

function query(value) {
  return {
    select() { return this; },
    lean: async () => value,
  };
}

function historyQuery(value) {
  return {
    sort() { return this; },
    limit() { return this; },
    populate() { return this; },
    lean: async () => value,
  };
}

async function withModelStubs(stubs, run) {
  const originals = [];
  for (const [object, key, value] of stubs) {
    originals.push([object, key, Object.getOwnPropertyDescriptor(object, key)]);
    Object.defineProperty(object, key, { configurable: true, writable: true, value });
  }
  try {
    await run();
  } finally {
    for (const [object, key, descriptor] of originals.reverse()) {
      if (descriptor) Object.defineProperty(object, key, descriptor);
      else delete object[key];
    }
  }
}

function validPayload(overrides = {}) {
  return {
    clientRecordId: recordId,
    studentId,
    classId,
    date: '2026-12-12',
    status: 'PRESENT',
    markedAt: '2026-12-12T08:30:00.000Z',
    ...overrides,
  };
}

function teacher(overrides = {}) {
  return {
    id: teacherId,
    role: 'TEACHER',
    schoolId,
    assignedClasses: [classId],
    ...overrides,
  };
}

function admin(overrides = {}) {
  return {
    id: teacherId,
    role: 'ADMIN',
    schoolId,
    ...overrides,
  };
}

test('sync route rejects a malformed batch envelope', async () => {
  const res = responseRecorder();
  await syncAttendance({ user: teacher(), body: { records: [] } }, res, assert.fail);
  assert.equal(res.statusCode, 400);
  assert.match(res.body.message, /between 1 and 100/);
});

test('sync validates calendar dates per record and does not access roster for invalid entries', async () => {
  let classLookups = 0;
  const res = responseRecorder();
  await withModelStubs([
    [Attendance, 'findOne', () => { throw new Error('should not query'); }],
    [Class, 'findOne', () => { classLookups += 1; return query(null); }],
  ], async () => {
    await syncAttendance({ user: teacher(), body: { records: [validPayload({ date: '2026-02-30' })] } }, res, assert.fail);
  });
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.results[0].code, 'invalid_date');
  assert.equal(classLookups, 0);
});

test('teacher cannot sync attendance for an unassigned class', async () => {
  const res = responseRecorder();
  await withModelStubs([
    [Attendance, 'findOne', () => query(null)],
    [Class, 'findOne', () => { throw new Error('unassigned class must be rejected before lookup'); }],
  ], async () => {
    await syncAttendance({ user: teacher({ assignedClasses: [] }), body: { records: [validPayload()] } }, res, assert.fail);
  });
  assert.deepEqual(res.body.results[0], {
    clientRecordId: recordId,
    outcome: 'failed',
    code: 'class_forbidden',
    message: 'You are not assigned to this class.',
    permanent: true,
  });
});

test('valid attendance is stored using authenticated school and user context', async () => {
  let created;
  const res = responseRecorder();
  await withModelStubs([
    [Attendance, 'findOne', () => query(null)],
    [Attendance, 'create', async (payload) => { created = payload; }],
    [Class, 'findOne', () => query({ _id: classId })],
    [Student, 'findOne', () => query({ _id: studentId })],
  ], async () => {
    await syncAttendance({
      user: teacher(),
      body: { records: [{ ...validPayload(), schoolId: 'eeeeeeeeeeeeeeeeeeeeeeee', markedBy: 'eeeeeeeeeeeeeeeeeeeeeeee' }] },
    }, res, assert.fail);
  });
  assert.equal(res.body.results[0].outcome, 'synced');
  assert.equal(created.schoolId, schoolId);
  assert.equal(created.markedBy, teacherId);
  assert.equal(created.date.toISOString(), '2026-12-12T00:00:00.000Z');
  assert.equal(created.status, 'PRESENT');
  assert.ok(created.syncedAt instanceof Date);
});

test('repeat submission with the same record ID and data is acknowledged idempotently', async () => {
  const existing = {
    schoolId,
    studentId,
    classId,
    date: new Date('2026-12-12T00:00:00.000Z'),
    status: 'PRESENT',
  };
  let creates = 0;
  const res = responseRecorder();
  await withModelStubs([
    [Attendance, 'findOne', () => query(existing)],
    [Attendance, 'create', async () => { creates += 1; }],
  ], async () => {
    await syncAttendance({ user: teacher(), body: { records: [validPayload()] } }, res, assert.fail);
  });
  assert.deepEqual(res.body.results[0], { clientRecordId: recordId, outcome: 'synced', duplicate: true });
  assert.equal(creates, 0);
});

test('reports are aggregated inside the authenticated school and teacher class scope', async () => {
  let pipeline;
  const res = responseRecorder();
  await withModelStubs([
    [Attendance, 'aggregate', async (value) => {
      pipeline = value;
      return [{ studentId, classId, studentName: 'Asha', rollNumber: '1', className: 'Grade 5', section: 'A', present: 2, absent: 1, daysRecorded: 3 }];
    }],
  ], async () => {
    await getAttendanceReport({ user: teacher(), query: { month: '2026-12' } }, res, assert.fail);
  });
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body.report, {
    present: 2,
    absent: 1,
    total: 3,
    students: [{ studentId, classId, studentName: 'Asha', rollNumber: '1', className: 'Grade 5', section: 'A', present: 2, absent: 1, daysRecorded: 3 }],
  });
  const match = pipeline[0].$match;
  assert.equal(match.schoolId.toString(), schoolId);
  assert.deepEqual(match.classId.$in.map((id) => id.toString()), [classId]);
  assert.equal(match.date.$gte.toISOString(), '2026-12-01T00:00:00.000Z');
  assert.equal(match.date.$lt.toISOString(), '2027-01-01T00:00:00.000Z');
});

test('report rejects invalid and conflicting period filters', async () => {
  for (const queryParams of [
    { date: '2026-02-30' },
    { month: '2026-13' },
    { date: '2026-12-12', month: '2026-12' },
  ]) {
    const res = responseRecorder();
    await getAttendanceReport({ user: teacher(), query: queryParams }, res, assert.fail);
    assert.equal(res.statusCode, 400);
  }
});

test('history returns school-scoped records with the selected date and audit details', async () => {
  let match;
  const res = responseRecorder();
  await withModelStubs([
    [Attendance, 'find', (value) => {
      match = value;
      return historyQuery([{
        _id: 'eeeeeeeeeeeeeeeeeeeeeeee',
        clientRecordId: recordId,
        studentId: { _id: studentId, name: 'Asha', rollNumber: '1' },
        classId: { _id: classId, name: 'Grade 5', section: 'A' },
        date: new Date('2026-12-12T00:00:00.000Z'),
        status: 'ABSENT',
        markedAt: new Date('2026-12-12T08:30:00.000Z'),
        syncedAt: new Date('2026-12-12T09:00:00.000Z'),
        correctionLogs: [{
          previousStatus: 'PRESENT',
          newStatus: 'ABSENT',
          reason: 'Teacher confirmed.',
          correctedAt: new Date('2026-12-12T09:00:00.000Z'),
          correctedBy: { _id: teacherId, name: 'School Admin' },
        }],
      }]);
    }],
  ], async () => {
    await getAttendanceHistory({
      user: teacher(),
      query: { classId, date: '2026-12-12' },
    }, res, assert.fail);
  });

  assert.equal(res.statusCode, 200);
  assert.equal(match.schoolId.toString(), schoolId);
  assert.equal(match.classId.toString(), classId);
  assert.equal(match.date.$gte.toISOString(), '2026-12-12T00:00:00.000Z');
  assert.equal(res.body.records[0].studentName, 'Asha');
  assert.equal(res.body.records[0].status, 'ABSENT');
  assert.deepEqual(res.body.records[0].corrections[0], {
    previousStatus: 'PRESENT',
    newStatus: 'ABSENT',
    reason: 'Teacher confirmed.',
    correctedAt: '2026-12-12T09:00:00.000Z',
    correctedBy: teacherId,
    correctedByName: 'School Admin',
  });
});

test('history rejects a teacher class outside the assigned set before querying records', async () => {
  const res = responseRecorder();
  await withModelStubs([
    [Attendance, 'find', () => { throw new Error('unauthorized class must not be queried'); }],
  ], async () => {
    await getAttendanceHistory({
      user: teacher({ assignedClasses: [] }),
      query: { classId },
    }, res, assert.fail);
  });
  assert.equal(res.statusCode, 403);
  assert.match(res.body.message, /not assigned/i);
});

test('history rejects invalid date and class filters', async () => {
  for (const queryParams of [
    { date: '2026-02-30' },
    { date: '2026-12-12', month: '2026-12' },
    { classId: 'not-an-id' },
  ]) {
    const res = responseRecorder();
    await getAttendanceHistory({ user: admin(), query: queryParams }, res, assert.fail);
    assert.equal(res.statusCode, 400);
  }
});

test('only an admin can correct attendance and a reason is required', async () => {
  const teacherRes = responseRecorder();
  await correctAttendance({ user: teacher(), params: { id: 'eeeeeeeeeeeeeeeeeeeeeeee' }, body: { status: 'ABSENT', reason: 'Reason' } }, teacherRes, assert.fail);
  assert.equal(teacherRes.statusCode, 403);

  const reasonRes = responseRecorder();
  await correctAttendance({ user: admin(), params: { id: 'eeeeeeeeeeeeeeeeeeeeeeee' }, body: { status: 'ABSENT', reason: '  ' } }, reasonRes, assert.fail);
  assert.equal(reasonRes.statusCode, 400);
});

test('admin attendance correction records previous status, new status, reason, and actor', async () => {
  const attendanceId = 'eeeeeeeeeeeeeeeeeeeeeeee';
  let queryFilter;
  let updateFilter;
  let updateDocument;
  let updateOptions;
  const correctedAt = new Date();
  const res = responseRecorder();
  await withModelStubs([
    [Attendance, 'findOne', (value) => {
      queryFilter = value;
      return query({ _id: attendanceId, status: 'PRESENT' });
    }],
    [Attendance, 'findOneAndUpdate', (filter, update, options) => {
      updateFilter = filter;
      updateDocument = update;
      updateOptions = options;
      return query({
        _id: attendanceId,
        clientRecordId: recordId,
        status: 'ABSENT',
        correctionLogs: [{ ...update.$push.correctionLogs, correctedAt }],
      });
    }],
  ], async () => {
    await correctAttendance({
      user: admin(),
      params: { id: attendanceId },
      body: { status: 'ABSENT', reason: '  Teacher confirmed the register.  ' },
    }, res, assert.fail);
  });

  assert.equal(res.statusCode, 200);
  assert.equal(queryFilter.schoolId.toString(), schoolId);
  assert.equal(updateFilter.status, 'PRESENT');
  assert.deepEqual(updateDocument.$set, { status: 'ABSENT' });
  assert.deepEqual(updateDocument.$push.correctionLogs, {
    previousStatus: 'PRESENT',
    newStatus: 'ABSENT',
    correctedBy: teacherId,
    correctedAt: updateDocument.$push.correctionLogs.correctedAt,
    reason: 'Teacher confirmed the register.',
  });
  assert.ok(updateDocument.$push.correctionLogs.correctedAt instanceof Date);
  assert.deepEqual(updateOptions, { new: true, runValidators: true });
  assert.deepEqual(res.body.attendance, {
    id: attendanceId,
    clientRecordId: recordId,
    status: 'ABSENT',
    correction: { ...updateDocument.$push.correctionLogs, correctedAt },
  });
});
