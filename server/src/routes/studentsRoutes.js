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

const router = express.Router();

router.get('/manage', protect, authorizeRoles('ADMIN'), getManagedStudents);
router.get('/', protect, getStudents);
router.post('/', protect, authorizeRoles('ADMIN'), createStudent);
router.patch(
  '/:id/status',
  protect,
  authorizeRoles('ADMIN'),
  updateStudentStatus
);
router.patch('/:id', protect, authorizeRoles('ADMIN'), updateStudent);

module.exports = router;
