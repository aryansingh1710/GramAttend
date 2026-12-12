const express = require('express');
const { correctAttendance, getAttendanceHistory, getAttendanceReport, syncAttendance } = require('../controllers/attendanceController');
const { protect } = require('../middleware/authMiddleware');

const router = express.Router();

router.post('/sync', protect, syncAttendance);
router.get('/history', protect, getAttendanceHistory);
router.patch('/:id', protect, correctAttendance);
router.get('/reports', protect, getAttendanceReport);

module.exports = router;
