const ApplicantAuthorization = require('../models/ApplicantAuthorization');
const SchoolApplication = require('../models/SchoolApplication');
const User = require('../models/User');
const { hashApplicantToken } = require('../utils/schoolApplication');
const { normalizeRole, ROLES } = require('../constants/roles');

async function applicantAuthorization(req, res, next) {
  const rawToken = req.get('x-applicant-session');
  if (typeof rawToken !== 'string' || rawToken.length < 40 || rawToken.length > 100) {
    return res.status(401).json({ status: 'error', message: 'Applicant verification is required.' });
  }
  try {
    const now = new Date();
    const authorization = await ApplicantAuthorization.findOne({
      sessionTokenHash: hashApplicantToken(rawToken),
      sessionExpiresAt: { $gt: now },
      sessionRevokedAt: { $exists: false },
    }).select('applicationId initialAdminId sessionExpiresAt').lean();
    if (!authorization) return res.status(401).json({ status: 'error', message: 'Applicant session is invalid or expired.' });
    const application = await SchoolApplication.findById(authorization.applicationId)
      .select('_id referenceId initialAdminId').lean();
    if (!application || String(application.initialAdminId) !== String(authorization.initialAdminId)) {
      return res.status(401).json({ status: 'error', message: 'Applicant session is invalid or expired.' });
    }
    const initialAdmin = await User.findById(authorization.initialAdminId).select('role isActive isActivated').lean();
    const pendingAdminState = initialAdmin &&
      typeof initialAdmin.isActive === 'boolean' &&
      initialAdmin.isActivated === false &&
      normalizeRole(initialAdmin.role) === ROLES.SCHOOL_ADMIN;
    if (!pendingAdminState) {
      return res.status(401).json({ status: 'error', message: 'Applicant session is invalid or expired.' });
    }
    req.applicant = {
      authorizationId: authorization._id,
      applicationId: authorization.applicationId,
      initialAdminId: authorization.initialAdminId,
      referenceId: application.referenceId,
    };
    return next();
  } catch (error) { return next(error); }
}

module.exports = { applicantAuthorization };
