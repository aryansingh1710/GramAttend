const express = require('express');
const {
  createParent, getChildAttendanceHistory, getChildAttendanceReport,
  linkParentChild, listManagedParents, listParentChildren, setParentStatus, unlinkParentChild,
} = require('../controllers/parentController');
const { protect } = require('../middleware/authMiddleware');
const { authorizeRoles } = require('../middleware/authorizeRoles');
const { ROLES } = require('../constants/roles');

const router = express.Router();
const schoolAdmin = authorizeRoles(ROLES.SCHOOL_ADMIN);
const parent = authorizeRoles(ROLES.PARENT);

router.get('/manage', protect, schoolAdmin, listManagedParents);
router.post('/', protect, schoolAdmin, createParent);
router.post('/:parentId/children', protect, schoolAdmin, linkParentChild);
router.delete('/:parentId/children/:studentId', protect, schoolAdmin, unlinkParentChild);
router.patch('/:parentId/status', protect, schoolAdmin, setParentStatus);
router.get('/children', protect, parent, listParentChildren);
router.get('/children/:studentId/history', protect, parent, getChildAttendanceHistory);
router.get('/children/:studentId/reports', protect, parent, getChildAttendanceReport);

module.exports = router;
