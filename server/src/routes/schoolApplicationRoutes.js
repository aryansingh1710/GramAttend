const express = require('express');
const {
  activateInitialAdmin, getApplicationStatus, registerSchoolApplication,
  resubmitApplication, resendActivation, resendApplicantVerification, revokeApplicantSession, verifyApplicantEmail,
} = require('../controllers/schoolApplicationController');
const { identityLimiter, publicLimiter } = require('../middleware/schoolApplicationRateLimit');
const { applicantAuthorization } = require('../middleware/applicantAuthorization');

const router = express.Router();
router.post('/register', publicLimiter(5), identityLimiter(5), registerSchoolApplication);
router.post('/resend-verification', publicLimiter(5), identityLimiter(3), resendApplicantVerification);
router.post('/verify-email', publicLimiter(10), identityLimiter(10), verifyApplicantEmail);
router.get('/status', publicLimiter(30), applicantAuthorization, identityLimiter(30), getApplicationStatus);
router.post('/resubmit', publicLimiter(5), applicantAuthorization, identityLimiter(5), resubmitApplication);
router.post('/session/revoke', publicLimiter(5), applicantAuthorization, identityLimiter(5), revokeApplicantSession);
router.post('/activate', publicLimiter(10), activateInitialAdmin);
router.post('/resend-activation', publicLimiter(3), applicantAuthorization, identityLimiter(3), resendActivation);
module.exports = router;
