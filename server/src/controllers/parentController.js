const crypto = require('node:crypto');
const mongoose = require('mongoose');
const ParentChild = require('../models/ParentChild');
const User = require('../models/User');
const Student = require('../models/Student');
const Class = require('../models/Class');
const Attendance = require('../models/Attendance');
const { hashPassword } = require('../utils/password');
const { ROLES } = require('../constants/roles');

const OBJECT_ID = /^[a-f\d]{24}$/i;
const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;
const MAX_HISTORY_RECORDS = 500;

function validId(value) {
  return typeof value === 'string' && OBJECT_ID.test(value) && mongoose.Types.ObjectId.isValid(value);
}

function dateRange(query) {
  const hasDate = query.date !== undefined;
  const hasMonth = query.month !== undefined;
  if (hasDate === hasMonth) return null;

  if (hasDate) {
    const match = DATE_ONLY.exec(query.date);
    if (!match) return null;
    const [, year, month, day] = match.map(Number);
    const start = new Date(Date.UTC(year, month - 1, day));
    if (start.getUTCFullYear() !== year || start.getUTCMonth() + 1 !== month || start.getUTCDate() !== day) return null;
    return { start, end: new Date(start.getTime() + 86400000), label: query.date };
  }

  if (typeof query.month !== 'string' || !/^\d{4}-\d{2}$/.test(query.month)) return null;
  const [year, month] = query.month.split('-').map(Number);
  if (month < 1 || month > 12) return null;
  return {
    start: new Date(Date.UTC(year, month - 1, 1)),
    end: new Date(Date.UTC(year, month, 1)),
    label: query.month,
  };
}

function parentResponse(parent, links = []) {
  return {
    id: parent._id.toString(),
    name: parent.name,
    email: parent.email,
    phone: parent.phone,
    role: parent.role,
    schoolId: parent.schoolId ? parent.schoolId.toString() : undefined,
    isActive: parent.isActive === true,
    mustChangePassword: parent.mustChangePassword === true,
    children: links
      .filter((link) => link.studentId)
      .map((link) => ({
        id: link.studentId._id.toString(),
        name: link.studentId.name,
        rollNumber: link.studentId.rollNumber,
        classId: link.studentId.classId?._id?.toString(),
        className: link.studentId.classId?.name,
        section: link.studentId.classId?.section,
      })),
  };
}

function safeError(next, message) {
  const error = new Error(message);
  error.statusCode = 500;
  return next(error);
}

async function listManagedParents(req, res, next) {
  try {
    const parents = await User.find({ role: ROLES.PARENT, schoolId: req.user.schoolId })
      .select('_id name email phone role schoolId isActive mustChangePassword')
      .sort({ name: 1, _id: 1 })
      .lean();
    const parentIds = parents.map((parent) => parent._id);
    const links = parentIds.length
      ? await ParentChild.find({ parentId: { $in: parentIds }, schoolId: req.user.schoolId, isActive: true })
          .populate({
            path: 'studentId',
            match: { schoolId: req.user.schoolId, isActive: true },
            select: 'name rollNumber classId',
            populate: { path: 'classId', match: { schoolId: req.user.schoolId, isActive: true }, select: 'name section' },
          })
          .lean()
      : [];
    const linksByParent = new Map();
    for (const link of links) {
      if (!link.studentId?.classId) continue;
      const key = link.parentId.toString();
      const records = linksByParent.get(key) || [];
      records.push(link);
      linksByParent.set(key, records);
    }
    return res.status(200).json({
      status: 'success',
      parents: parents.map((parent) => parentResponse(parent, linksByParent.get(parent._id.toString()) || [])),
    });
  } catch (error) {
    console.error('Parent roster query failed:', error);
    return safeError(next, 'Unable to retrieve parent accounts.');
  }
}

function normalizeEmail(value) {
  if (typeof value !== 'string' || !value.trim()) return undefined;
  return value.trim().toLowerCase();
}

function normalizePhone(value) {
  if (typeof value !== 'string' || !value.trim()) return undefined;
  return value.trim().replace(/[\s\-()]/g, '');
}

async function createParent(req, res, next) {
  const body = req.body;
  if (!body || typeof body !== 'object' || Array.isArray(body) ||
    Object.keys(body).some((key) => !['name', 'email', 'phone'].includes(key))) {
    return res.status(400).json({ status: 'error', message: 'Provide a name and valid parent contact information.' });
  }
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const email = normalizeEmail(body.email);
  const phone = normalizePhone(body.phone);
  if (!name || name.length > 120 || (!email && !phone) ||
    (email && !/^\S+@\S+\.\S+$/.test(email)) ||
    (phone && !/^\+?[1-9]\d{9,14}$/.test(phone))) {
    return res.status(400).json({ status: 'error', message: 'Provide a name and valid email or phone.' });
  }

  try {
    const contactFilter = [
      ...(email ? [{ email }] : []),
      ...(phone ? [{ phone }] : []),
    ];
    if (await User.findOne({ $or: contactFilter }).select('_id').lean()) {
      return res.status(409).json({ status: 'error', message: 'An account with this email or phone already exists.' });
    }

    const temporaryPassword = `Aa1!${crypto.randomBytes(24).toString('base64url')}`;
    const parent = await User.create({
      name,
      ...(email ? { email } : {}),
      ...(phone ? { phone } : {}),
      password: await hashPassword(temporaryPassword),
      role: ROLES.PARENT,
      schoolId: req.user.schoolId,
      assignedClasses: [],
      isActive: true,
      mustChangePassword: true,
    });
    return res.status(201).json({
      status: 'success',
      parent: parentResponse(parent),
      temporaryPassword,
    });
  } catch (error) {
    if (error?.code === 11000) {
      return res.status(409).json({ status: 'error', message: 'An account with this email or phone already exists.' });
    }
    console.error('Parent account creation failed:', error);
    return safeError(next, 'Unable to create parent account.');
  }
}

async function linkParentChild(req, res, next) {
  if (!validId(req.params.parentId) || !validId(req.body?.studentId)) {
    return res.status(400).json({ status: 'error', message: 'A valid parent ID and student ID are required.' });
  }
  try {
    const parent = await User.findOne({
      _id: req.params.parentId,
      role: ROLES.PARENT,
      schoolId: req.user.schoolId,
      isActive: true,
    }).select('_id').lean();
    const student = await Student.findOne({
      _id: req.body.studentId,
      schoolId: req.user.schoolId,
      isActive: true,
    }).select('_id classId').lean();
    if (!parent || !student) {
      return res.status(404).json({ status: 'error', message: 'Active parent or student was not found in this school.' });
    }
    const activeClass = await Class.findOne({
      _id: student.classId,
      schoolId: req.user.schoolId,
      isActive: true,
    }).select('_id').lean();
    if (!activeClass) {
      return res.status(400).json({ status: 'error', message: 'The student must belong to an active class in this school.' });
    }
    const activeLink = await ParentChild.findOne({ studentId: student._id, isActive: true }).select('_id').lean();
    if (activeLink) {
      return res.status(409).json({ status: 'error', message: 'This student already has a linked parent account.' });
    }
    await ParentChild.create({
      parentId: parent._id,
      studentId: student._id,
      schoolId: req.user.schoolId,
      linkedBy: req.user.id,
      isActive: true,
    });
    return res.status(201).json({ status: 'success', message: 'Parent linked to student.' });
  } catch (error) {
    if (error?.code === 11000) {
      return res.status(409).json({ status: 'error', message: 'This student already has a linked parent account.' });
    }
    console.error('Parent-child link failed:', error);
    return safeError(next, 'Unable to link parent and student.');
  }
}

async function unlinkParentChild(req, res, next) {
  if (!validId(req.params.parentId) || !validId(req.params.studentId)) {
    return res.status(400).json({ status: 'error', message: 'A valid parent ID and student ID are required.' });
  }
  try {
    const unlinked = await ParentChild.findOneAndUpdate(
      {
        parentId: req.params.parentId,
        studentId: req.params.studentId,
        schoolId: req.user.schoolId,
        isActive: true,
      },
      { $set: { isActive: false, unlinkedBy: req.user.id, unlinkedAt: new Date() } },
      { new: true }
    ).select('_id').lean();
    if (!unlinked) {
      return res.status(404).json({ status: 'error', message: 'Active parent-child link was not found.' });
    }
    return res.status(200).json({ status: 'success', message: 'Parent link removed.' });
  } catch (error) {
    console.error('Parent-child unlink failed:', error);
    return safeError(next, 'Unable to remove parent link.');
  }
}

async function setParentStatus(req, res, next) {
  if (!validId(req.params.parentId) || !req.body || typeof req.body.isActive !== 'boolean' ||
    Object.keys(req.body).some((key) => key !== 'isActive')) {
    return res.status(400).json({ status: 'error', message: 'A valid parent ID and boolean isActive value are required.' });
  }
  const filter = { _id: req.params.parentId, role: ROLES.PARENT, schoolId: req.user.schoolId };
  try {
    const updated = await User.findOneAndUpdate(
      { ...filter, isActive: !req.body.isActive },
      { $set: { isActive: req.body.isActive }, $inc: { tokenVersion: 1 } },
      { new: true, runValidators: true }
    ).select('_id name email phone role schoolId isActive mustChangePassword tokenVersion').lean();
    if (updated) return res.status(200).json({ status: 'success', parent: parentResponse(updated) });

    const existing = await User.findOne(filter).select('_id name email phone role schoolId isActive mustChangePassword').lean();
    if (!existing) return res.status(404).json({ status: 'error', message: 'Parent account was not found in this school.' });
    return res.status(200).json({ status: 'success', parent: parentResponse(existing) });
  } catch (error) {
    console.error('Parent account status update failed:', error);
    return safeError(next, 'Unable to update parent account status.');
  }
}

async function requireLinkedStudent(req, res) {
  if (!validId(req.params.studentId)) {
    res.status(400).json({ status: 'error', message: 'A valid student ID is required.' });
    return null;
  }
  const link = await ParentChild.findOne({
    parentId: req.user.id,
    studentId: req.params.studentId,
    schoolId: req.user.schoolId,
    isActive: true,
  }).select('_id').lean();
  if (!link) {
    res.status(404).json({ status: 'error', message: 'Linked student was not found.' });
    return null;
  }
  const student = await Student.findOne({
    _id: req.params.studentId,
    schoolId: req.user.schoolId,
    isActive: true,
  }).select('_id name rollNumber classId').populate({
    path: 'classId', match: { schoolId: req.user.schoolId, isActive: true }, select: 'name section',
  }).lean();
  if (!student || !student.classId) {
    res.status(404).json({ status: 'error', message: 'Linked student was not found.' });
    return null;
  }
  return student;
}

async function listParentChildren(req, res, next) {
  try {
    const links = await ParentChild.find({
      parentId: req.user.id,
      schoolId: req.user.schoolId,
      isActive: true,
    }).populate({
      path: 'studentId',
      match: { schoolId: req.user.schoolId, isActive: true },
      select: 'name rollNumber classId',
      populate: { path: 'classId', match: { schoolId: req.user.schoolId, isActive: true }, select: 'name section' },
    }).lean();
    const children = links.filter((link) => link.studentId?.classId).map((link) => ({
      id: link.studentId._id.toString(),
      name: link.studentId.name,
      rollNumber: link.studentId.rollNumber,
      classId: link.studentId.classId._id.toString(),
      className: link.studentId.classId.name,
      section: link.studentId.classId.section,
    }));
    return res.status(200).json({ status: 'success', children });
  } catch (error) {
    console.error('Parent children query failed:', error);
    return safeError(next, 'Unable to retrieve linked students.');
  }
}

async function getChildAttendanceHistory(req, res, next) {
  try {
    const student = await requireLinkedStudent(req, res);
    if (!student) return;
    const range = req.query.date !== undefined || req.query.month !== undefined
      ? dateRange(req.query)
      : undefined;
    if (range === null) {
      return res.status(400).json({ status: 'error', message: 'Provide one valid date (YYYY-MM-DD) or month (YYYY-MM).' });
    }
    const filter = {
      schoolId: req.user.schoolId,
      studentId: student._id,
      ...(range ? { date: { $gte: range.start, $lt: range.end } } : {}),
    };
    const records = await Attendance.find(filter)
      .sort({ date: -1, markedAt: -1, _id: -1 })
      .limit(MAX_HISTORY_RECORDS)
      .select('date status markedAt')
      .lean();
    return res.status(200).json({
      status: 'success',
      child: { id: student._id.toString(), name: student.name, rollNumber: student.rollNumber },
      records: records.map((record) => ({
        date: record.date instanceof Date ? record.date.toISOString().slice(0, 10) : new Date(record.date).toISOString().slice(0, 10),
        status: record.status,
        markedAt: record.markedAt ? new Date(record.markedAt).toISOString() : null,
      })),
    });
  } catch (error) {
    console.error('Parent attendance history query failed:', error);
    return safeError(next, 'Unable to retrieve linked student attendance.');
  }
}

async function getChildAttendanceReport(req, res, next) {
  const range = dateRange(req.query);
  if (!range) {
    return res.status(400).json({ status: 'error', message: 'Provide one valid date (YYYY-MM-DD) or month (YYYY-MM).' });
  }
  try {
    const student = await requireLinkedStudent(req, res);
    if (!student) return;
    const groups = await Attendance.aggregate([
      { $match: {
        schoolId: new mongoose.Types.ObjectId(req.user.schoolId),
        studentId: student._id,
        date: { $gte: range.start, $lt: range.end },
      } },
      { $group: { _id: '$status', count: { $sum: 1 } } },
    ]);
    const present = groups.find((group) => group._id === 'PRESENT')?.count || 0;
    const absent = groups.find((group) => group._id === 'ABSENT')?.count || 0;
    const total = present + absent;
    return res.status(200).json({
      status: 'success',
      child: { id: student._id.toString(), name: student.name, rollNumber: student.rollNumber },
      period: range.label,
      report: { present, absent, total, rate: total ? Math.round((present / total) * 1000) / 10 : 0 },
    });
  } catch (error) {
    console.error('Parent attendance report query failed:', error);
    return safeError(next, 'Unable to retrieve linked student attendance summary.');
  }
}

module.exports = {
  createParent,
  getChildAttendanceHistory,
  getChildAttendanceReport,
  linkParentChild,
  listManagedParents,
  listParentChildren,
  setParentStatus,
  unlinkParentChild,
};
