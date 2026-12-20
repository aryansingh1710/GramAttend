const express = require('express');
const {
  createClass,
  getClasses,
  getManagedClasses,
  updateClass,
  updateClassStatus,
} = require('../controllers/rosterController');
const { protect } = require('../middleware/authMiddleware');
const { authorizeRoles } = require('../middleware/authorizeRoles');
const { ROLES } = require('../constants/roles');

const router = express.Router();

router.get('/manage', protect, authorizeRoles(ROLES.SCHOOL_ADMIN), getManagedClasses);
router.get('/', protect, getClasses);
router.post('/', protect, authorizeRoles(ROLES.SCHOOL_ADMIN), createClass);
router.patch(
  '/:id/status',
  protect,
  authorizeRoles(ROLES.SCHOOL_ADMIN),
  updateClassStatus
);
router.patch('/:id', protect, authorizeRoles(ROLES.SCHOOL_ADMIN), updateClass);

module.exports = router;
