const express = require('express');
const {
  createTeacher,
  getManagedTeachers,
  updateTeacher,
  updateTeacherClasses,
  updateTeacherStatus,
} = require('../controllers/teacherController');
const { protect } = require('../middleware/authMiddleware');
const { authorizeRoles } = require('../middleware/authorizeRoles');
const { ROLES } = require('../constants/roles');

const router = express.Router();

router.get('/manage', protect, authorizeRoles(ROLES.SCHOOL_ADMIN), getManagedTeachers);
router.post('/', protect, authorizeRoles(ROLES.SCHOOL_ADMIN), createTeacher);
router.patch(
  '/:id/classes',
  protect,
  authorizeRoles(ROLES.SCHOOL_ADMIN),
  updateTeacherClasses
);
router.patch(
  '/:id/status',
  protect,
  authorizeRoles(ROLES.SCHOOL_ADMIN),
  updateTeacherStatus
);
router.patch('/:id', protect, authorizeRoles(ROLES.SCHOOL_ADMIN), updateTeacher);

module.exports = router;
