const crypto = require('node:crypto');
const mongoose = require('mongoose');
const Class = require('../models/Class');
const User = require('../models/User');
const { hashPassword } = require('../utils/password');

function isValidObjectId(value) {
  return (
    typeof value === 'string' &&
    /^[a-f\d]{24}$/i.test(value) &&
    mongoose.Types.ObjectId.isValid(value)
  );
}

function toIdString(value) {
  return value && typeof value.toString === 'function'
    ? value.toString()
    : value;
}

function hasAdminSchool(req, res) {
  if (isValidObjectId(req.user.schoolId)) {
    return true;
  }
  res.status(403).json({
    status: 'error',
    message: 'A valid school context is required.',
  });
  return false;
}

function forwardSafeTeacherError(error, next, message) {
  console.error('Teacher database operation failed:', error);
  const safeError = new Error(message);
  safeError.statusCode = 500;
  return next(safeError);
}

function handleTeacherError(error, res, next, fallbackMessage) {
  if (error && error.code === 11000) {
    return res.status(409).json({
      status: 'error',
      message: 'An account with this email or phone already exists.',
    });
  }
  if (
    error &&
    (error.name === 'ValidationError' || error.name === 'CastError')
  ) {
    return res.status(400).json({
      status: 'error',
      message: 'Invalid teacher data.',
    });
  }
  return forwardSafeTeacherError(error, next, fallbackMessage);
}

function teacherResponse(teacher) {
  return {
    _id: toIdString(teacher._id),
    name: teacher.name,
    email: teacher.email,
    phone: teacher.phone,
    assignedClasses: Array.isArray(teacher.assignedClasses)
      ? teacher.assignedClasses.map(toIdString)
      : [],
    isActive: teacher.isActive,
  };
}

function normalizeEmail(value) {
  if (typeof value !== 'string') {
    return null;
  }
  const email = value.trim().toLowerCase();
  return /^\S+@\S+\.\S+$/.test(email) ? email : null;
}

function normalizePhone(value) {
  if (typeof value !== 'string') {
    return null;
  }
  const phone = value.trim().replace(/[\s\-()]/g, '');
  return /^\+?[1-9]\d{9,14}$/.test(phone) ? phone : null;
}

async function validateAssignedClasses(classIds, schoolId) {
  if (!Array.isArray(classIds)) {
    return null;
  }
  const normalizedIds = [];
  const seen = new Set();
  for (const id of classIds) {
    if (!isValidObjectId(id)) {
      return null;
    }
    const normalizedId = id.toLowerCase();
    if (seen.has(normalizedId)) {
      return null;
    }
    seen.add(normalizedId);
    normalizedIds.push(normalizedId);
  }
  if (normalizedIds.length === 0) {
    return [];
  }

  const classes = await Class.find({
    _id: { $in: normalizedIds },
    schoolId,
    isActive: true,
  })
    .select('_id')
    .lean();
  const activeIds = new Set(
    classes.map((record) => toIdString(record._id).toLowerCase())
  );
  return normalizedIds.every((id) => activeIds.has(id))
    ? normalizedIds
    : null;
}

function createTemporaryPassword() {
  return `Aa1!${crypto.randomBytes(24).toString('base64url')}`;
}

async function getManagedTeachers(req, res, next) {
  if (!hasAdminSchool(req, res)) {
    return;
  }

  try {
    const teachers = await User.find({
      schoolId: req.user.schoolId,
      role: 'TEACHER',
    })
      .select('_id name email phone assignedClasses isActive')
      .lean();
    return res.status(200).json({
      status: 'success',
      teachers: teachers.map(teacherResponse),
    });
  } catch (error) {
    return forwardSafeTeacherError(
      error,
      next,
      'Unable to retrieve teachers.'
    );
  }
}

async function createTeacher(req, res, next) {
  if (!hasAdminSchool(req, res)) {
    return;
  }

  const body =
    req.body && typeof req.body === 'object' && !Array.isArray(req.body)
      ? req.body
      : {};
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const email = body.email == null || body.email === ''
    ? undefined
    : normalizeEmail(body.email);
  const phone = body.phone == null || body.phone === ''
    ? undefined
    : normalizePhone(body.phone);
  if (
    !name ||
    (body.email != null && body.email !== '' && !email) ||
    (body.phone != null && body.phone !== '' && !phone) ||
    (!email && !phone)
  ) {
    return res.status(400).json({
      status: 'error',
      message: 'A name and at least one valid email or phone are required.',
    });
  }

  const requestedClasses =
    body.assignedClasses === undefined ? [] : body.assignedClasses;

  try {
    const assignedClasses = await validateAssignedClasses(
      requestedClasses,
      req.user.schoolId
    );
    if (!assignedClasses) {
      return res.status(400).json({
        status: 'error',
        message:
          'assignedClasses must contain unique IDs for active classes in your school.',
      });
    }

    const temporaryPassword = createTemporaryPassword();
    const password = await hashPassword(temporaryPassword);
    const teacher = await User.create({
      name,
      email,
      phone,
      password,
      role: 'TEACHER',
      schoolId: req.user.schoolId,
      assignedClasses,
      isActive: true,
      mustChangePassword: true,
    });

    return res.status(201).json({
      status: 'success',
      teacher: teacherResponse(teacher),
      temporaryPassword,
    });
  } catch (error) {
    return handleTeacherError(
      error,
      res,
      next,
      'Unable to create teacher.'
    );
  }
}

function validRequestBody(body) {
  return body && typeof body === 'object' && !Array.isArray(body);
}

async function updateTeacher(req, res, next) {
  if (!hasAdminSchool(req, res)) {
    return;
  }
  if (!isValidObjectId(req.params.id)) {
    return res.status(400).json({
      status: 'error',
      message: 'Invalid teacher ID.',
    });
  }

  const body = validRequestBody(req.body) ? req.body : {};
  const allowedFields = ['name', 'email', 'phone'];
  if (
    Object.keys(body).length === 0 ||
    Object.keys(body).some((field) => !allowedFields.includes(field))
  ) {
    return res.status(400).json({
      status: 'error',
      message: 'Only name, email, and phone may be updated.',
    });
  }

  const updates = {};
  if (Object.prototype.hasOwnProperty.call(body, 'name')) {
    if (typeof body.name !== 'string' || !body.name.trim()) {
      return res.status(400).json({
        status: 'error',
        message: 'Name must be a non-empty string.',
      });
    }
    updates.name = body.name.trim();
  }
  if (Object.prototype.hasOwnProperty.call(body, 'email')) {
    if (body.email === null) {
      // Explicit null means clear; omitted means leave unchanged.
    } else if (typeof body.email !== 'string' || !normalizeEmail(body.email)) {
      return res.status(400).json({
        status: 'error',
        message: 'Email must be valid.',
      });
    }
    else updates.email = normalizeEmail(body.email);
  }
  if (Object.prototype.hasOwnProperty.call(body, 'phone')) {
    if (body.phone === null) {
    } else if (typeof body.phone !== 'string' || !normalizePhone(body.phone)) {
      return res.status(400).json({
        status: 'error',
        message: 'Phone must be valid.',
      });
    }
    else updates.phone = normalizePhone(body.phone);
  }

  const clearsEmail = body.email === null && Object.prototype.hasOwnProperty.call(body, 'email');
  const clearsPhone = body.phone === null && Object.prototype.hasOwnProperty.call(body, 'phone');
  if (clearsEmail && clearsPhone) {
    return res.status(400).json({ status: 'error', message: 'At least one of email or phone must be provided.' });
  }

  const updateOperators = { $set: {}, $unset: {} };
  for (const field of ['name', 'email', 'phone']) {
    if (!Object.prototype.hasOwnProperty.call(body, field)) continue;
    if (body[field] === null) updateOperators.$unset[field] = 1;
    else updateOperators.$set[field] = updates[field];
  }
  if (Object.keys(updateOperators.$set).length === 0) delete updateOperators.$set;
  if (Object.keys(updateOperators.$unset).length === 0) delete updateOperators.$unset;

  const nextEmail = clearsEmail ? null : (Object.prototype.hasOwnProperty.call(body, 'email') ? updates.email : '$email');
  const nextPhone = clearsPhone ? null : (Object.prototype.hasOwnProperty.call(body, 'phone') ? updates.phone : '$phone');
  const contactInvariant = {
    $expr: {
      $or: [
        { $and: [{ $ne: [nextEmail, null] }, { $ne: [nextEmail, ''] }] },
        { $and: [{ $ne: [nextPhone, null] }, { $ne: [nextPhone, ''] }] },
      ],
    },
  };

  try {
    const filter = {
        _id: req.params.id,
        schoolId: req.user.schoolId,
        role: 'TEACHER',
      };
    const teacher = await User.findOneAndUpdate(
      { ...filter, ...contactInvariant },
      updateOperators,
      { new: true, runValidators: true }
    )
      .select('_id name email phone assignedClasses isActive')
      .lean();
    if (!teacher) {
      const existing = await User.findOne(filter).select('_id').lean();
      return existing
        ? res.status(400).json({ status: 'error', message: 'At least one of email or phone must be provided.' })
        : res.status(404).json({ status: 'error', message: 'Teacher not found.' });
    }
    return res.status(200).json({
      status: 'success',
      teacher: teacherResponse(teacher),
    });
  } catch (error) {
    return handleTeacherError(
      error,
      res,
      next,
      'Unable to update teacher.'
    );
  }
}

async function updateTeacherClasses(req, res, next) {
  if (!hasAdminSchool(req, res)) {
    return;
  }
  if (!isValidObjectId(req.params.id)) {
    return res.status(400).json({
      status: 'error',
      message: 'Invalid teacher ID.',
    });
  }

  const body = validRequestBody(req.body) ? req.body : {};
  if (
    Object.keys(body).length !== 1 ||
    !Object.prototype.hasOwnProperty.call(body, 'assignedClasses')
  ) {
    return res.status(400).json({
      status: 'error',
      message: 'Only assignedClasses may be updated.',
    });
  }

  const filter = {
    _id: req.params.id,
    schoolId: req.user.schoolId,
    role: 'TEACHER',
  };

  try {
    const existing = await User.findOne(filter).select('_id').lean();
    if (!existing) {
      return res.status(404).json({
        status: 'error',
        message: 'Teacher not found.',
      });
    }
    const assignedClasses = await validateAssignedClasses(
      body.assignedClasses,
      req.user.schoolId
    );
    if (!assignedClasses) {
      return res.status(400).json({
        status: 'error',
        message:
          'assignedClasses must contain unique IDs for active classes in your school.',
      });
    }

    const teacher = await User.findOneAndUpdate(
      filter,
      { assignedClasses },
      { new: true, runValidators: true }
    )
      .select('_id name email phone assignedClasses isActive')
      .lean();
    if (!teacher) {
      return res.status(404).json({
        status: 'error',
        message: 'Teacher not found.',
      });
    }
    return res.status(200).json({
      status: 'success',
      teacher: teacherResponse(teacher),
    });
  } catch (error) {
    return handleTeacherError(
      error,
      res,
      next,
      'Unable to update teacher classes.'
    );
  }
}

async function updateTeacherStatus(req, res, next) {
  if (!hasAdminSchool(req, res)) {
    return;
  }
  if (!isValidObjectId(req.params.id)) {
    return res.status(400).json({
      status: 'error',
      message: 'Invalid teacher ID.',
    });
  }

  const body = validRequestBody(req.body) ? req.body : {};
  if (
    typeof body.isActive !== 'boolean' ||
    Object.keys(body).some((field) => field !== 'isActive')
  ) {
    return res.status(400).json({
      status: 'error',
      message: 'Only a boolean isActive value is allowed.',
    });
  }

  try {
    const teacher = await User.findOneAndUpdate(
      {
        _id: req.params.id,
        schoolId: req.user.schoolId,
        role: 'TEACHER',
      },
      { isActive: body.isActive },
      { new: true, runValidators: true }
    )
      .select('_id name email phone assignedClasses isActive')
      .lean();
    if (!teacher) {
      return res.status(404).json({
        status: 'error',
        message: 'Teacher not found.',
      });
    }
    return res.status(200).json({
      status: 'success',
      teacher: teacherResponse(teacher),
    });
  } catch (error) {
    return handleTeacherError(
      error,
      res,
      next,
      'Unable to update teacher status.'
    );
  }
}

module.exports = {
  createTeacher,
  getManagedTeachers,
  updateTeacher,
  updateTeacherClasses,
  updateTeacherStatus,
};
