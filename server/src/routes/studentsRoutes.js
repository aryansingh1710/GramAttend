const express = require('express');
const {
  createStudent,
  getManagedStudents,
  getStudents,
  updateStudent,
  updateStudentStatus,
} = require('../controllers/rosterController');
const { protect } = require('../middleware/authMiddleware');
const { authorizeRoles } = require('../middleware/authorizeRoles');
const { ROLES } = require('../constants/roles');

const router = express.Router();

router.get('/manage', protect, authorizeRoles(ROLES.SCHOOL_ADMIN), getManagedStudents);
router.get('/', protect, getStudents);
router.post('/', protect, authorizeRoles(ROLES.SCHOOL_ADMIN), createStudent);
router.patch(
  '/:id/status',
  protect,
  authorizeRoles(ROLES.SCHOOL_ADMIN),
  updateStudentStatus
);
router.patch('/:id', protect, authorizeRoles(ROLES.SCHOOL_ADMIN), updateStudent);

module.exports = router;
