const User = require('../models/User');
const { comparePassword, hashPassword } = require('../utils/password');
const { generateToken } = require('../utils/token');
const { hasApprovedSchoolAccess } = require('../utils/schoolAccess');

function normalizePhone(value) {
  return value.trim().replace(/[\s\-()]/g, '');
}

function safeUserResponse(user) {
  return {
    id: user._id.toString(),
    name: user.name,
    email: user.email,
    phone: user.phone,
    role: user.role,
    schoolId: user.schoolId ? user.schoolId.toString() : undefined,
    assignedClasses: Array.isArray(user.assignedClasses)
      ? user.assignedClasses.map((id) => id.toString())
      : [],
    mustChangePassword: user.mustChangePassword === true,
  };
}

function isStrongPassword(password) {
  return (
    typeof password === 'string' &&
    password.length >= 12 &&
    password.length <= 72 &&
    /^[\x20-\x7e]+$/.test(password) &&
    /[a-z]/.test(password) &&
    /[A-Z]/.test(password) &&
    /\d/.test(password) &&
    /[^A-Za-z0-9]/.test(password)
  );
}

async function loginUser(req, res, next) {
  try {
    const { email, phone, password } = req.body || {};

    const hasEmail = typeof email === 'string' && email.trim().length > 0;
    const hasPhone = typeof phone === 'string' && phone.trim().length > 0;

    if (hasEmail && hasPhone) {
      return res.status(400).json({
        status: 'error',
        message: 'Provide either email or phone, not both.',
      });
    }

    if (!hasEmail && !hasPhone) {
      return res.status(400).json({
        status: 'error',
        message: 'Email or phone is required.',
      });
    }

    if (typeof password !== 'string' || password.length === 0) {
      return res.status(400).json({
        status: 'error',
        message: 'Password is required.',
      });
    }

    const query = hasEmail
      ? { email: email.trim().toLowerCase() }
      : { phone: normalizePhone(phone) };

    const user = await User.findOne(query).select('+password');

    if (!user || !user.isActive || user.isActivated === false) {
      return res.status(401).json({
        status: 'error',
        message: 'Invalid credentials.',
      });
    }

    const tokenVersion =
      user.tokenVersion === undefined ? 0 : user.tokenVersion;
    if (!Number.isSafeInteger(tokenVersion) || tokenVersion < 0) {
      return res.status(401).json({
        status: 'error',
        message: 'Invalid credentials.',
      });
    }

    const isMatch = await comparePassword(password, user.password);
    if (!isMatch) {
      return res.status(401).json({
        status: 'error',
        message: 'Invalid credentials.',
      });
    }

    if (!(await hasApprovedSchoolAccess(user))) {
      return res.status(403).json({
        status: 'error',
        code: 'SCHOOL_ACCESS_BLOCKED',
        message: 'School access is not available.',
      });
    }

    const token = generateToken({
      id: user._id.toString(),
      role: user.role,
      tokenVersion,
    });

    return res.status(200).json({
      status: 'success',
      message: 'Login successful',
      token,
      user: safeUserResponse(user),
    });
  } catch (error) {
    return next(error);
  }
}

async function getCurrentUser(req, res, next) {
  try {
    if (!req.user || !req.user.id) {
      return res.status(401).json({
        status: 'error',
        message: 'Not authorized.',
      });
    }

    const user = await User.findById(req.user.id).select('-password');

    if (!user || !user.isActive || user.isActivated === false) {
      return res.status(401).json({
        status: 'error',
        message: 'Not authorized, user not found or inactive.',
      });
    }

    return res.status(200).json({
      status: 'success',
      user: safeUserResponse(user),
    });
  } catch (error) {
    return next(error);
  }
}

async function logoutUser(req, res, next) {
  try {
    if (!req.user || !req.user.id) {
      return res.status(401).json({
        status: 'error',
        message: 'Not authorized.',
      });
    }

    const updatedUser = await User.findOneAndUpdate(
      { _id: req.user.id, isActive: true },
      { $inc: { tokenVersion: 1 } },
      { new: true, runValidators: true }
    ).select('_id');

    if (!updatedUser) {
      return res.status(401).json({
        status: 'error',
        message: 'Not authorized, user not found or inactive.',
      });
    }

    return res.status(200).json({
      status: 'success',
      message: 'Logged out successfully.',
    });
  } catch {
    const safeError = new Error('Unable to complete logout.');
    safeError.statusCode = 500;
    return next(safeError);
  }
}

async function changePassword(req, res, next) {
  try {
    const body = req.body;
    const allowedFields = ['currentPassword', 'newPassword'];
    if (
      !body ||
      typeof body !== 'object' ||
      Array.isArray(body) ||
      Object.keys(body).some((key) => !allowedFields.includes(key)) ||
      typeof body.currentPassword !== 'string' ||
      body.currentPassword.length === 0 ||
      typeof body.newPassword !== 'string'
    ) {
      return res.status(400).json({
        status: 'error',
        message: 'Current and new passwords are required.',
      });
    }

    if (!isStrongPassword(body.newPassword)) {
      return res.status(400).json({
        status: 'error',
        message:
          'New password must be 12-72 ASCII characters and include uppercase, lowercase, a number, and a symbol.',
      });
    }

    const user = await User.findById(req.user.id).select('+password');
    if (!user || !user.isActive) {
      return res.status(401).json({
        status: 'error',
        message: 'Not authorized, user not found or inactive.',
      });
    }

    if (!(await comparePassword(body.currentPassword, user.password))) {
      return res.status(401).json({
        status: 'error',
        message: 'Current password is incorrect.',
      });
    }

    const currentTokenVersion =
      user.tokenVersion === undefined ? 0 : user.tokenVersion;
    if (
      !Number.isSafeInteger(currentTokenVersion) ||
      currentTokenVersion !== req.user.tokenVersion
    ) {
      return res.status(409).json({
        status: 'error',
        message: 'Password changed before this request completed. Please sign in again.',
      });
    }

    if (await comparePassword(body.newPassword, user.password)) {
      return res.status(400).json({
        status: 'error',
        message: 'New password must differ from the current password.',
      });
    }

    const password = await hashPassword(body.newPassword);
    const tokenVersionFilter = req.user.tokenVersion === 0
      ? {
          $or: [
            { tokenVersion: 0 },
            { tokenVersion: { $exists: false } },
          ],
        }
      : { tokenVersion: req.user.tokenVersion };
    const updatedUser = await User.findOneAndUpdate(
      {
        _id: req.user.id,
        isActive: true,
        password: user.password,
        ...tokenVersionFilter,
      },
      {
        $set: {
          password,
          mustChangePassword: false,
        },
        $inc: { tokenVersion: 1 },
      },
      { new: true, runValidators: true }
    ).select('-password');

    if (!updatedUser) {
      return res.status(409).json({
        status: 'error',
        message: 'Password changed before this request completed. Please sign in again.',
      });
    }

    return res.status(200).json({
      status: 'success',
      message: 'Password changed successfully. Please sign in again.',
      user: safeUserResponse(updatedUser),
    });
  } catch (error) {
    console.error('Password change operation failed:', error);
    const safeError = new Error('Unable to change password.');
    safeError.statusCode = 500;
    return next(safeError);
  }
}

module.exports = { changePassword, isStrongPassword, loginUser, getCurrentUser, logoutUser };
