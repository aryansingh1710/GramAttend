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

const router = express.Router();

router.get('/manage', protect, authorizeRoles('ADMIN'), getManagedClasses);
router.get('/', protect, getClasses);
router.post('/', protect, authorizeRoles('ADMIN'), createClass);
router.patch(
  '/:id/status',
  protect,
  authorizeRoles('ADMIN'),
  updateClassStatus
);
router.patch('/:id', protect, authorizeRoles('ADMIN'), updateClass);

module.exports = router;
