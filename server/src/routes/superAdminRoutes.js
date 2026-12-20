const express = require('express');
const { decideSchoolApproval, getPlatformOverview, listSchoolApprovals } = require('../controllers/superAdminController');
const { protect } = require('../middleware/authMiddleware');
const { authorizeRoles } = require('../middleware/authorizeRoles');
const { ROLES } = require('../constants/roles');
const { approveSchoolApplication, getApplicationForReview, listPendingApplications } = require('../controllers/schoolApplicationController');

const router = express.Router();

router.get('/overview', protect, authorizeRoles(ROLES.SUPER_ADMIN), getPlatformOverview);
router.get('/schools/approvals', protect, authorizeRoles(ROLES.SUPER_ADMIN), listSchoolApprovals);
router.patch('/schools/:schoolId/approval', protect, authorizeRoles(ROLES.SUPER_ADMIN), decideSchoolApproval);
router.get('/applications', protect, authorizeRoles(ROLES.SUPER_ADMIN), listPendingApplications);
router.get('/applications/:applicationId', protect, authorizeRoles(ROLES.SUPER_ADMIN), getApplicationForReview);
router.patch('/applications/:applicationId/decision', protect, authorizeRoles(ROLES.SUPER_ADMIN), approveSchoolApplication);

module.exports = router;
