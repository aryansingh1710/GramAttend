const express = require('express');
const { getPlatformOverview } = require('../controllers/superAdminController');
const { protect } = require('../middleware/authMiddleware');
const { authorizeRoles } = require('../middleware/authorizeRoles');

const router = express.Router();

router.get('/overview', protect, authorizeRoles('SUPER_ADMIN'), getPlatformOverview);

module.exports = router;
