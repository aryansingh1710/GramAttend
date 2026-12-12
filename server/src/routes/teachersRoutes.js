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

const router = express.Router();

router.get('/manage', protect, authorizeRoles('ADMIN'), getManagedTeachers);
router.post('/', protect, authorizeRoles('ADMIN'), createTeacher);
router.patch(
  '/:id/classes',
  protect,
  authorizeRoles('ADMIN'),
  updateTeacherClasses
);
router.patch(
  '/:id/status',
  protect,
  authorizeRoles('ADMIN'),
  updateTeacherStatus
);
router.patch('/:id', protect, authorizeRoles('ADMIN'), updateTeacher);

module.exports = router;
