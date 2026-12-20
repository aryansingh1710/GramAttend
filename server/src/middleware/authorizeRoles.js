const { hasRole } = require('../constants/roles');

function authorizeRoles(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        status: 'error',
        message: 'Not authorized, user context missing.',
      });
    }

    if (!hasRole(req.user.role, ...allowedRoles)) {
      return res.status(403).json({
        status: 'error',
        message: 'Forbidden, insufficient role permissions.',
      });
    }

    return next();
  };
}

module.exports = { authorizeRoles };
