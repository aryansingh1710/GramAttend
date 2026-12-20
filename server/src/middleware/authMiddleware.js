const jwt = require('jsonwebtoken');
const User = require('../models/User');
const { validateJwtSecret } = require('../config/jwtConfig');
const { normalizeRole } = require('../constants/roles');
const { hasApprovedSchoolAccess } = require('../utils/schoolAccess');

async function authenticate(req, res, next, { allowPasswordChangeOnly = false, allowUnapprovedLogout = false } = {}) {
  const authHeader = req.headers && req.headers.authorization;

  if (typeof authHeader !== 'string' || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({
      status: 'error',
      message: 'Not authorized, token missing or malformed.',
    });
  }

  const token = authHeader.slice(7).trim();
  if (!token) {
    return res.status(401).json({
      status: 'error',
      message: 'Not authorized, token missing.',
    });
  }

  let secret;
  try {
    secret = validateJwtSecret();
  } catch {
    return res.status(500).json({
      status: 'error',
      message: 'Authentication configuration error.',
    });
  }

  let decoded;
  try {
    decoded = jwt.verify(token, secret, { algorithms: ['HS256'] });
  } catch {
    return res.status(401).json({
      status: 'error',
      message: 'Not authorized, token invalid or expired.',
    });
  }

  const userId = decoded && (decoded.id || decoded.userId || decoded.sub);
  if (!userId) {
    return res.status(401).json({
      status: 'error',
      message: 'Not authorized, invalid token payload.',
    });
  }

  try {
    const user = await User.findById(userId).select('-password');

    if (!user || !user.isActive || user.isActivated === false) {
      return res.status(401).json({
        status: 'error',
        message: 'Not authorized, user not found or inactive.',
      });
    }

    const userTokenVersion =
      user.tokenVersion === undefined ? 0 : user.tokenVersion;
    if (
      !Number.isSafeInteger(decoded.tokenVersion) ||
      decoded.tokenVersion < 0 ||
      !Number.isSafeInteger(userTokenVersion) ||
      decoded.tokenVersion !== userTokenVersion
    ) {
      return res.status(401).json({
        status: 'error',
        message: 'Not authorized, token version invalid or expired.',
      });
    }

    req.user = {
      id: user._id.toString(),
      role: normalizeRole(user.role),
      schoolId: user.schoolId ? user.schoolId.toString() : undefined,
      assignedClasses: Array.isArray(user.assignedClasses)
        ? user.assignedClasses.map((id) => id.toString())
        : [],
      mustChangePassword: user.mustChangePassword === true,
      tokenVersion: decoded.tokenVersion,
    };

    if (!allowUnapprovedLogout && !(await hasApprovedSchoolAccess(user))) {
      return res.status(403).json({
        status: 'error',
        code: 'SCHOOL_ACCESS_BLOCKED',
        message: 'School access is not available.',
      });
    }

    if (req.user.mustChangePassword && !allowPasswordChangeOnly) {
      return res.status(403).json({
        status: 'error',
        code: 'PASSWORD_CHANGE_REQUIRED',
        message: 'Change your password before accessing this resource.',
      });
    }

    return next();
  } catch (error) {
    return next(error);
  }
}

function protect(req, res, next) {
  return authenticate(req, res, next);
}

function protectPasswordChange(req, res, next) {
  return authenticate(req, res, next, { allowPasswordChangeOnly: true });
}

function protectLogout(req, res, next) {
  return authenticate(req, res, next, { allowPasswordChangeOnly: true, allowUnapprovedLogout: true });
}

module.exports = { protect, protectPasswordChange, protectLogout };
