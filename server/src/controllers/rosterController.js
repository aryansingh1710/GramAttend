const mongoose = require('mongoose');
const Class = require('../models/Class');
const Student = require('../models/Student');
const { hasRole, ROLES } = require('../constants/roles');

function respondForbidden(res) {
  return res.status(403).json({
    status: 'error',
    message: 'Not authorized to access the roster.',
  });
}

function hasRosterAccess(req) {
  return (
    req.user &&
    (hasRole(req.user.role, ROLES.SCHOOL_ADMIN) || hasRole(req.user.role, ROLES.TEACHER)) &&
    isValidObjectId(req.user.schoolId)
  );
}

async function findAuthorizedClasses(user) {
  const filter = {
    schoolId: user.schoolId,
    isActive: true,
  };

  if (hasRole(user.role, ROLES.TEACHER)) {
    const assignedClasses = (user.assignedClasses || []).filter((id) =>
      mongoose.Types.ObjectId.isValid(id)
    );
    if (assignedClasses.length === 0) {
      return [];
    }
    filter._id = { $in: assignedClasses };
  }

  return Class.find(filter).select('_id name section').lean();
}

function toIdString(value) {
  return value && typeof value.toString === 'function'
    ? value.toString()
    : value;
}

function isValidObjectId(value) {
  return (
    typeof value === 'string' &&
    /^[a-f\d]{24}$/i.test(value) &&
    mongoose.Types.ObjectId.isValid(value)
  );
}

function forwardSafeClassError(error, next, message) {
  console.error('Class database operation failed:', error);
  const safeError = new Error(message);
  safeError.statusCode = 500;
  return next(safeError);
}

async function getClasses(req, res, next) {
  if (!hasRosterAccess(req)) {
    return respondForbidden(res);
  }

  try {
    const classes = await findAuthorizedClasses(req.user);
    return res.status(200).json({
      status: 'success',
      classes: classes.map((record) => ({
        _id: toIdString(record._id),
        name: record.name,
        section: record.section,
      })),
    });
  } catch (error) {
    return forwardSafeClassError(error, next, 'Unable to retrieve classes.');
  }
}

async function getManagedClasses(req, res, next) {
  if (!isValidObjectId(req.user.schoolId)) {
    return res.status(403).json({
      status: 'error',
      message: 'School context is required to manage classes.',
    });
  }

  try {
    const classes = await Class.find({
      schoolId: req.user.schoolId,
    })
      .select('_id name section isActive')
      .lean();

    return res.status(200).json({
      status: 'success',
      classes: classes.map(managementResponse),
    });
  } catch (error) {
    return forwardSafeClassError(
      error,
      next,
      'Unable to retrieve classes.'
    );
  }
}

function validRequestBody(body) {
  return body && typeof body === 'object' && !Array.isArray(body);
}

function classManagementError(error, res, next, fallbackMessage) {
  if (error && error.code === 11000) {
    return res.status(409).json({
      status: 'error',
      message:
        'A class with this name and section already exists in this school. Reactivate the existing class instead.',
    });
  }

  if (error && error.name === 'ValidationError') {
    return res.status(400).json({
      status: 'error',
      message: 'Invalid class data.',
    });
  }

  return forwardSafeClassError(error, next, fallbackMessage);
}

function validClassId(id) {
  return isValidObjectId(id);
}

function managementResponse(record) {
  return {
    _id: toIdString(record._id),
    name: record.name,
    section: record.section,
    isActive: record.isActive,
  };
}

function hasSchoolContext(req, res) {
  if (isValidObjectId(req.user.schoolId)) {
    return true;
  }

  res.status(403).json({
    status: 'error',
    message: 'School context is required to manage classes.',
  });
  return false;
}

async function createClass(req, res, next) {
  if (!hasSchoolContext(req, res)) {
    return;
  }

  const body = validRequestBody(req.body) ? req.body : {};
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const section =
    typeof body.section === 'string'
      ? body.section.trim().toUpperCase()
      : '';
  if (!name || !section) {
    return res.status(400).json({
      status: 'error',
      message: 'Name and section are required.',
    });
  }

  try {
    const record = await Class.create({
      name,
      section,
      schoolId: req.user.schoolId,
    });
    return res.status(201).json({
      status: 'success',
      class: managementResponse(record),
    });
  } catch (error) {
    return classManagementError(
      error,
      res,
      next,
      'Unable to create class.'
    );
  }
}

async function updateClass(req, res, next) {
  if (!hasSchoolContext(req, res)) {
    return;
  }
  if (!validClassId(req.params.id)) {
    return res.status(400).json({
      status: 'error',
      message: 'Invalid class ID.',
    });
  }

  const body = validRequestBody(req.body) ? req.body : {};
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
  if (Object.prototype.hasOwnProperty.call(body, 'section')) {
    if (typeof body.section !== 'string' || !body.section.trim()) {
      return res.status(400).json({
        status: 'error',
        message: 'Section must be a non-empty string.',
      });
    }
    updates.section = body.section.trim().toUpperCase();
  }
  if (Object.keys(updates).length === 0) {
    return res.status(400).json({
      status: 'error',
      message: 'At least one of name or section is required.',
    });
  }

  try {
    const record = await Class.findOneAndUpdate(
      { _id: req.params.id, schoolId: req.user.schoolId },
      updates,
      { new: true, runValidators: true }
    )
      .select('_id name section isActive')
      .lean();

    if (!record) {
      return res.status(404).json({
        status: 'error',
        message: 'Class not found.',
      });
    }

    return res.status(200).json({
      status: 'success',
      class: managementResponse(record),
    });
  } catch (error) {
    return classManagementError(
      error,
      res,
      next,
      'Unable to update class.'
    );
  }
}

async function updateClassStatus(req, res, next) {
  if (!hasSchoolContext(req, res)) {
    return;
  }
  if (!validClassId(req.params.id)) {
    return res.status(400).json({
      status: 'error',
      message: 'Invalid class ID.',
    });
  }

  const body = validRequestBody(req.body) ? req.body : {};
  if (typeof body.isActive !== 'boolean') {
    return res.status(400).json({
      status: 'error',
      message: 'isActive must be a boolean.',
    });
  }

  try {
    const record = await Class.findOneAndUpdate(
      { _id: req.params.id, schoolId: req.user.schoolId },
      { isActive: body.isActive },
      { new: true, runValidators: true }
    )
      .select('_id name section isActive')
      .lean();

    if (!record) {
      return res.status(404).json({
        status: 'error',
        message: 'Class not found.',
      });
    }

    return res.status(200).json({
      status: 'success',
      class: managementResponse(record),
    });
  } catch (error) {
    return classManagementError(
      error,
      res,
      next,
      'Unable to update class status.'
    );
  }
}

function forwardSafeStudentError(error, next, message) {
  console.error('Student database operation failed:', error);
  const safeError = new Error(message);
  safeError.statusCode = 500;
  return next(safeError);
}

function studentManagementError(error, res, next, fallbackMessage) {
  if (error && error.code === 11000) {
    return res.status(409).json({
      status: 'error',
      message:
        'A student with this roll number already exists in this class. Reactivate the existing student instead.',
    });
  }

  if (error && error.name === 'ValidationError') {
    return res.status(400).json({
      status: 'error',
      message: 'Invalid student data.',
    });
  }

  return forwardSafeStudentError(error, next, fallbackMessage);
}

function studentManagementResponse(record) {
  return {
    _id: toIdString(record._id),
    name: record.name,
    rollNumber: record.rollNumber,
    classId: toIdString(record.classId),
    isActive: record.isActive,
  };
}

function findActiveSchoolClass(classId, schoolId) {
  return Class.findOne({
    _id: classId,
    schoolId,
    isActive: true,
  })
    .select('_id')
    .lean();
}

async function getManagedStudents(req, res, next) {
  if (!hasSchoolContext(req, res)) {
    return;
  }

  try {
    const students = await Student.find({
      schoolId: req.user.schoolId,
    })
      .select('_id name rollNumber classId isActive')
      .lean();

    return res.status(200).json({
      status: 'success',
      students: students.map(studentManagementResponse),
    });
  } catch (error) {
    return forwardSafeStudentError(
      error,
      next,
      'Unable to retrieve students.'
    );
  }
}

async function createStudent(req, res, next) {
  if (!hasSchoolContext(req, res)) {
    return;
  }

  const body = validRequestBody(req.body) ? req.body : {};
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const rollNumber =
    typeof body.rollNumber === 'string' ? body.rollNumber.trim() : '';
  const classId = body.classId;

  if (!name || !rollNumber || !isValidObjectId(classId)) {
    return res.status(400).json({
      status: 'error',
      message: 'Name, rollNumber, and a valid classId are required.',
    });
  }

  try {
    const classRecord = await findActiveSchoolClass(
      classId,
      req.user.schoolId
    );
    if (!classRecord) {
      return res.status(400).json({
        status: 'error',
        message: 'classId must reference an active class in your school.',
      });
    }

    const record = await Student.create({
      name,
      rollNumber,
      classId,
      schoolId: req.user.schoolId,
    });
    return res.status(201).json({
      status: 'success',
      student: studentManagementResponse(record),
    });
  } catch (error) {
    return studentManagementError(
      error,
      res,
      next,
      'Unable to create student.'
    );
  }
}

async function updateStudent(req, res, next) {
  if (!hasSchoolContext(req, res)) {
    return;
  }
  if (!validClassId(req.params.id)) {
    return res.status(400).json({
      status: 'error',
      message: 'Invalid student ID.',
    });
  }

  const body = validRequestBody(req.body) ? req.body : {};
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
  if (Object.prototype.hasOwnProperty.call(body, 'rollNumber')) {
    if (typeof body.rollNumber !== 'string' || !body.rollNumber.trim()) {
      return res.status(400).json({
        status: 'error',
        message: 'Roll number must be a non-empty string.',
      });
    }
    updates.rollNumber = body.rollNumber.trim();
  }
  if (Object.prototype.hasOwnProperty.call(body, 'classId')) {
    if (!isValidObjectId(body.classId)) {
      return res.status(400).json({
        status: 'error',
        message: 'Invalid class ID.',
      });
    }
    updates.classId = body.classId;
  }
  if (Object.keys(updates).length === 0) {
    return res.status(400).json({
      status: 'error',
      message: 'At least one of name, rollNumber, or classId is required.',
    });
  }

  try {
    const filter = {
      _id: req.params.id,
      schoolId: req.user.schoolId,
    };
    const existing = await Student.findOne(filter)
      .select('_id classId')
      .lean();
    if (!existing) {
      return res.status(404).json({
        status: 'error',
        message: 'Student not found.',
      });
    }

    if (
      updates.classId &&
      toIdString(existing.classId).toLowerCase() !==
        updates.classId.toLowerCase()
    ) {
      const classRecord = await findActiveSchoolClass(
        updates.classId,
        req.user.schoolId
      );
      if (!classRecord) {
        return res.status(400).json({
          status: 'error',
          message: 'classId must reference an active class in your school.',
        });
      }
    }

    const record = await Student.findOneAndUpdate(
      filter,
      updates,
      { new: true, runValidators: true }
    )
      .select('_id name rollNumber classId isActive')
      .lean();
    if (!record) {
      return res.status(404).json({
        status: 'error',
        message: 'Student not found.',
      });
    }

    return res.status(200).json({
      status: 'success',
      student: studentManagementResponse(record),
    });
  } catch (error) {
    return studentManagementError(
      error,
      res,
      next,
      'Unable to update student.'
    );
  }
}

async function updateStudentStatus(req, res, next) {
  if (!hasSchoolContext(req, res)) {
    return;
  }
  if (!validClassId(req.params.id)) {
    return res.status(400).json({
      status: 'error',
      message: 'Invalid student ID.',
    });
  }

  const body = validRequestBody(req.body) ? req.body : {};
  if (
    typeof body.isActive !== 'boolean' ||
    Object.keys(body).some((key) => key !== 'isActive')
  ) {
    return res.status(400).json({
      status: 'error',
      message: 'Only a boolean isActive value is allowed.',
    });
  }

  try {
    const record = await Student.findOneAndUpdate(
      { _id: req.params.id, schoolId: req.user.schoolId },
      { isActive: body.isActive },
      { new: true, runValidators: true }
    )
      .select('_id name rollNumber classId isActive')
      .lean();
    if (!record) {
      return res.status(404).json({
        status: 'error',
        message: 'Student not found.',
      });
    }

    return res.status(200).json({
      status: 'success',
      student: studentManagementResponse(record),
    });
  } catch (error) {
    return studentManagementError(
      error,
      res,
      next,
      'Unable to update student status.'
    );
  }
}

async function getStudents(req, res, next) {
  if (!hasRosterAccess(req)) {
    return respondForbidden(res);
  }

  try {
    const classes = await findAuthorizedClasses(req.user);
    const classIds = classes.map((record) => record._id);
    if (classIds.length === 0) {
      return res.status(200).json({ status: 'success', students: [] });
    }

    const students = await Student.find({
      schoolId: req.user.schoolId,
      classId: { $in: classIds },
      isActive: true,
    })
      .select('_id name rollNumber classId')
      .lean();

    return res.status(200).json({
      status: 'success',
      students: students.map((record) => ({
        _id: toIdString(record._id),
        name: record.name,
        rollNumber: record.rollNumber,
        classId: toIdString(record.classId),
      })),
    });
  } catch (error) {
    return forwardSafeClassError(
      error,
      next,
      'Unable to retrieve students.'
    );
  }
}

module.exports = {
  createClass,
  createStudent,
  getClasses,
  getManagedClasses,
  getManagedStudents,
  getStudents,
  updateClass,
  updateClassStatus,
  updateStudent,
  updateStudentStatus,
};
