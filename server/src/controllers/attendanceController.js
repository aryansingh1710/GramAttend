const mongoose = require('mongoose');
const Attendance = require('../models/Attendance');
const Class = require('../models/Class');
const Student = require('../models/Student');
const { hasRole, ROLES } = require('../constants/roles');

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const OBJECT_ID = /^[a-f\d]{24}$/i;
const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;
const MAX_SYNC_BATCH = 100;
const MAX_HISTORY_RECORDS = 500;

function isCalendarDate(value) {
  if (typeof value !== 'string') return false;
  const match = DATE_ONLY.exec(value);
  if (!match) return false;
  const [, year, month, day] = match.map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() + 1 === month && date.getUTCDate() === day;
}

function validUserContext(user) {
  return user &&
    (hasRole(user.role, ROLES.SCHOOL_ADMIN) || hasRole(user.role, ROLES.TEACHER)) &&
    OBJECT_ID.test(user.schoolId || '');
}

function failed(clientRecordId, code, message, permanent = true) {
  return { clientRecordId, outcome: 'failed', code, message, permanent };
}

function sameAttendance(existing, payload, schoolId) {
  return existing.schoolId.toString() === schoolId &&
    existing.studentId.toString() === payload.studentId &&
    existing.classId.toString() === payload.classId &&
    existing.date.toISOString().slice(0, 10) === payload.date &&
    existing.status === payload.status;
}

async function syncOne(payload, user, caches) {
  const id = typeof payload?.clientRecordId === 'string' ? payload.clientRecordId : null;
  if (!id || !UUID_V4.test(id)) return failed(id, 'invalid_record_id', 'Record ID must be a UUID v4.');
  if (!OBJECT_ID.test(payload?.studentId || '') || !OBJECT_ID.test(payload?.classId || '')) {
    return failed(id, 'invalid_roster_id', 'Student or class ID is invalid.');
  }
  if (!isCalendarDate(payload?.date)) return failed(id, 'invalid_date', 'Attendance date must be a valid YYYY-MM-DD date.');
  if (!['PRESENT', 'ABSENT'].includes(payload?.status)) return failed(id, 'invalid_status', 'Attendance status must be PRESENT or ABSENT.');
  if (payload.markedAt !== undefined && (typeof payload.markedAt !== 'string' || !Number.isFinite(Date.parse(payload.markedAt)))) {
    return failed(id, 'invalid_marked_at', 'Marked time is invalid.');
  }

  const schoolId = user.schoolId;
  if (hasRole(user.role, ROLES.TEACHER) && !(user.assignedClasses || []).includes(payload.classId)) {
    return failed(id, 'class_forbidden', 'You are not assigned to this class.');
  }
  const existing = await Attendance.findOne({ clientRecordId: id }).lean();
  if (existing) {
    return sameAttendance(existing, payload, schoolId)
      ? { clientRecordId: id, outcome: 'synced', duplicate: true }
      : failed(id, 'record_id_conflict', 'This record ID is already used for different attendance data.');
  }

  const classKey = `${schoolId}:${payload.classId}`;
  if (!caches.classes.has(classKey)) {
    caches.classes.set(classKey, Class.findOne({ _id: payload.classId, schoolId }).select('_id').lean());
  }
  const classRecord = await caches.classes.get(classKey);
  if (!classRecord) return failed(id, 'class_not_found', 'Class does not belong to this school.');

  const studentKey = `${schoolId}:${payload.classId}:${payload.studentId}`;
  if (!caches.students.has(studentKey)) {
    caches.students.set(studentKey, Student.findOne({
      _id: payload.studentId,
      schoolId,
      classId: payload.classId,
    }).select('_id').lean());
  }
  const student = await caches.students.get(studentKey);
  if (!student) return failed(id, 'student_not_found', 'Student does not belong to this class and school.');

  try {
    await Attendance.create({
      clientRecordId: id,
      schoolId,
      studentId: payload.studentId,
      classId: payload.classId,
      date: new Date(`${payload.date}T00:00:00.000Z`),
      status: payload.status,
      markedBy: user.id,
      markedAt: payload.markedAt ? new Date(payload.markedAt) : new Date(),
      syncedAt: new Date(),
    });
    return { clientRecordId: id, outcome: 'synced' };
  } catch (error) {
    if (error?.code === 11000) {
      const byId = await Attendance.findOne({ clientRecordId: id }).lean();
      if (byId) {
        return sameAttendance(byId, payload, schoolId)
          ? { clientRecordId: id, outcome: 'synced', duplicate: true }
          : failed(id, 'record_id_conflict', 'This record ID is already used for different attendance data.');
      }
      const existingAttendance = await Attendance.findOne({
        schoolId,
        studentId: payload.studentId,
        date: new Date(`${payload.date}T00:00:00.000Z`),
      }).lean();
      if (existingAttendance && sameAttendance(existingAttendance, payload, schoolId)) {
        return { clientRecordId: id, outcome: 'synced', duplicate: true };
      }
      return failed(id, 'duplicate_attendance', 'Attendance already exists for this student and date.');
    }
    console.error('Attendance sync failed:', error);
    return failed(id, 'server_error', 'Server could not save this record. Please retry.', false);
  }
}

async function syncAttendance(req, res, next) {
  if (!validUserContext(req.user)) {
    return res.status(403).json({ status: 'error', message: 'A valid school account is required.' });
  }
  if (!hasRole(req.user.role, ROLES.TEACHER)) {
    return res.status(403).json({ status: 'error', message: 'Only teachers may submit attendance.' });
  }
  const records = req.body?.records;
  if (!Array.isArray(records) || records.length === 0 || records.length > MAX_SYNC_BATCH) {
    return res.status(400).json({
      status: 'error',
      message: `records must contain between 1 and ${MAX_SYNC_BATCH} attendance items.`,
    });
  }

  try {
    const caches = { classes: new Map(), students: new Map() };
    const results = [];
    for (const payload of records) {
      try {
        results.push(await syncOne(payload, req.user, caches));
      } catch (error) {
        console.error('Attendance record processing failed:', error);
        results.push(failed(payload?.clientRecordId || null, 'server_error', 'Server could not process this record. Please retry.', false));
      }
    }
    return res.status(200).json({ status: 'success', results });
  } catch (error) {
    return next(error);
  }
}

async function correctAttendance(req, res, next) {
  if (!validUserContext(req.user)) {
    return res.status(403).json({ status: 'error', message: 'A valid school account is required.' });
  }
  if (!hasRole(req.user.role, ROLES.SCHOOL_ADMIN)) {
    return res.status(403).json({ status: 'error', message: 'Only a school admin can correct attendance.' });
  }
  if (!OBJECT_ID.test(req.params.id || '')) {
    return res.status(400).json({ status: 'error', message: 'Invalid attendance ID.' });
  }

  const status = req.body?.status;
  const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
  if (!['PRESENT', 'ABSENT'].includes(status)) {
    return res.status(400).json({ status: 'error', message: 'Attendance status must be PRESENT or ABSENT.' });
  }
  if (!reason || reason.length > 300) {
    return res.status(400).json({ status: 'error', message: 'Provide a correction reason of 1 to 300 characters.' });
  }

  try {
    const filter = {
      _id: new mongoose.Types.ObjectId(req.params.id),
      schoolId: new mongoose.Types.ObjectId(req.user.schoolId),
    };
    const existing = await Attendance.findOne(filter).lean();
    if (!existing) {
      return res.status(404).json({ status: 'error', message: 'Attendance record was not found in this school.' });
    }
    if (existing.status === status) {
      return res.status(409).json({ status: 'error', message: 'Attendance already has this status.' });
    }

    const correctedAt = new Date();
    const corrected = await Attendance.findOneAndUpdate(
      { ...filter, status: existing.status },
      {
        $set: { status },
        $push: {
          correctionLogs: {
            previousStatus: existing.status,
            newStatus: status,
            correctedBy: req.user.id,
            correctedAt,
            reason,
          },
        },
      },
      { new: true, runValidators: true }
    ).lean();
    if (!corrected) {
      return res.status(409).json({ status: 'error', message: 'This attendance record changed. Reload it and try again.' });
    }

    return res.status(200).json({
      status: 'success',
      attendance: {
        id: idString(corrected._id),
        clientRecordId: corrected.clientRecordId,
        status: corrected.status,
        correction: corrected.correctionLogs?.at(-1) || null,
      },
    });
  } catch (error) {
    console.error('Attendance correction failed:', error);
    return next(new Error('Unable to correct attendance.'));
  }
}

function reportDateRange(query) {
  if (query.date !== undefined && query.month === undefined) {
    if (!isCalendarDate(query.date)) return null;
    const start = new Date(`${query.date}T00:00:00.000Z`);
    return { start, end: new Date(start.getTime() + 86400000) };
  }
  if (query.month !== undefined && query.date === undefined && /^\d{4}-(0[1-9]|1[0-2])$/.test(query.month)) {
    const [year, month] = query.month.split('-').map(Number);
    return { start: new Date(Date.UTC(year, month - 1, 1)), end: new Date(Date.UTC(year, month, 1)) };
  }
  return null;
}

function historyDateRange(query) {
  const hasDate = query.date !== undefined;
  const hasMonth = query.month !== undefined;
  if (!hasDate && !hasMonth) return undefined;
  return reportDateRange(query);
}

function idString(value) {
  if (value === null || value === undefined) return null;
  const id = typeof value === 'object' && value._id !== undefined ? value._id : value;
  return id === null || id === undefined ? null : id.toString();
}

function isoString(value) {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isFinite(date.getTime()) ? date.toISOString() : null;
}

async function getAttendanceHistory(req, res, next) {
  if (!validUserContext(req.user)) {
    return res.status(403).json({ status: 'error', message: 'A valid school account is required.' });
  }

  const { classId } = req.query;
  if (classId !== undefined && !OBJECT_ID.test(classId)) {
    return res.status(400).json({ status: 'error', message: 'Invalid class ID.' });
  }
  const range = historyDateRange(req.query);
  if (range === null) {
    return res.status(400).json({ status: 'error', message: 'Provide one valid date (YYYY-MM-DD) or month (YYYY-MM).' });
  }

  const match = { schoolId: new mongoose.Types.ObjectId(req.user.schoolId) };
  if (hasRole(req.user.role, ROLES.TEACHER)) {
    const assigned = (req.user.assignedClasses || []).filter((id) => OBJECT_ID.test(id));
    if (classId !== undefined && !assigned.includes(classId)) {
      return res.status(403).json({ status: 'error', message: 'You are not assigned to this class.' });
    }
    if (!assigned.length) return res.status(200).json({ status: 'success', records: [], truncated: false });
    match.classId = { $in: assigned.map((id) => new mongoose.Types.ObjectId(id)) };
  }
  if (classId !== undefined) match.classId = new mongoose.Types.ObjectId(classId);
  if (range) match.date = { $gte: range.start, $lt: range.end };

  try {
    const records = await Attendance.find(match)
      .sort({ date: -1, markedAt: -1, createdAt: -1, _id: -1 })
      .limit(MAX_HISTORY_RECORDS + 1)
      .populate({ path: 'studentId', match: { schoolId: req.user.schoolId }, select: 'name rollNumber' })
      .populate({ path: 'classId', match: { schoolId: req.user.schoolId }, select: 'name section' })
      .populate({ path: 'correctionLogs.correctedBy', match: { schoolId: req.user.schoolId }, select: 'name' })
      .lean();
    const truncated = records.length > MAX_HISTORY_RECORDS;
    const visibleRecords = records.slice(0, MAX_HISTORY_RECORDS).map((record) => ({
      id: idString(record._id),
      clientRecordId: record.clientRecordId,
      studentId: idString(record.studentId),
      studentName: record.studentId?.name || null,
      rollNumber: record.studentId?.rollNumber || null,
      classId: idString(record.classId),
      className: record.classId?.name || null,
      section: record.classId?.section || null,
      date: isoString(record.date)?.slice(0, 10) || null,
      status: record.status,
      markedAt: isoString(record.markedAt),
      syncedAt: isoString(record.syncedAt),
      corrections: (record.correctionLogs || []).map((log) => ({
        previousStatus: log.previousStatus,
        newStatus: log.newStatus,
        reason: log.reason,
        correctedAt: isoString(log.correctedAt),
        correctedBy: idString(log.correctedBy),
        correctedByName: log.correctedBy?.name || null,
      })),
      syncStatus: 'SYNCED',
    }));
    return res.status(200).json({ status: 'success', records: visibleRecords, truncated });
  } catch (error) {
    console.error('Attendance history query failed:', error);
    return next(new Error('Unable to retrieve attendance history.'));
  }
}

async function getAttendanceReport(req, res, next) {
  if (!validUserContext(req.user)) {
    return res.status(403).json({ status: 'error', message: 'A valid school account is required.' });
  }
  const range = reportDateRange(req.query);
  if (!range) {
    return res.status(400).json({ status: 'error', message: 'Provide one valid date (YYYY-MM-DD) or month (YYYY-MM).' });
  }
  const match = {
    schoolId: new mongoose.Types.ObjectId(req.user.schoolId),
    date: { $gte: range.start, $lt: range.end },
  };
  if (hasRole(req.user.role, ROLES.TEACHER)) {
    const assigned = (req.user.assignedClasses || []).filter((id) => OBJECT_ID.test(id));
    if (!assigned.length) {
      return res.status(200).json({ status: 'success', report: { present: 0, absent: 0, total: 0, students: [] } });
    }
    match.classId = { $in: assigned.map((id) => new mongoose.Types.ObjectId(id)) };
  }
  if (req.query.classId !== undefined) {
    if (!OBJECT_ID.test(req.query.classId)) {
      return res.status(400).json({ status: 'error', message: 'Invalid class ID.' });
    }
    if (hasRole(req.user.role, ROLES.TEACHER) && !(req.user.assignedClasses || []).includes(req.query.classId)) {
      return res.status(403).json({ status: 'error', message: 'You are not assigned to this class.' });
    }
    match.classId = new mongoose.Types.ObjectId(req.query.classId);
  }

  try {
    const students = await Attendance.aggregate([
      { $match: match },
      {
        $group: {
          _id: { classId: '$classId', studentId: '$studentId' },
          present: { $sum: { $cond: [{ $eq: ['$status', 'PRESENT'] }, 1, 0] } },
          absent: { $sum: { $cond: [{ $eq: ['$status', 'ABSENT'] }, 1, 0] } },
          dates: { $addToSet: '$date' },
        },
      },
      { $lookup: { from: 'students', localField: '_id.studentId', foreignField: '_id', as: 'student' } },
      { $unwind: { path: '$student', preserveNullAndEmptyArrays: true } },
      { $lookup: { from: 'classes', localField: '_id.classId', foreignField: '_id', as: 'classroom' } },
      { $unwind: { path: '$classroom', preserveNullAndEmptyArrays: true } },
      {
        $project: {
          _id: 0,
          studentId: { $toString: '$_id.studentId' },
          classId: { $toString: '$_id.classId' },
          studentName: '$student.name',
          rollNumber: '$student.rollNumber',
          className: '$classroom.name',
          section: '$classroom.section',
          present: 1,
          absent: 1,
          daysRecorded: { $size: '$dates' },
        },
      },
      { $sort: { className: 1, section: 1, rollNumber: 1, studentName: 1 } },
    ]);
    const present = students.reduce((total, item) => total + item.present, 0);
    const absent = students.reduce((total, item) => total + item.absent, 0);
    return res.status(200).json({
      status: 'success',
      report: { present, absent, total: present + absent, students },
    });
  } catch (error) {
    console.error('Attendance report query failed:', error);
    return next(new Error('Unable to retrieve attendance report.'));
  }
}

module.exports = { correctAttendance, getAttendanceHistory, getAttendanceReport, syncAttendance };
