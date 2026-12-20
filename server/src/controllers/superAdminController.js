const Attendance = require('../models/Attendance');
const School = require('../models/School');
const Student = require('../models/Student');
const User = require('../models/User');
const SchoolApplication = require('../models/SchoolApplication');
const { ROLES } = require('../constants/roles');

async function listSchoolApprovals(req, res, next) {
  const status = req.query.status || 'PENDING';
  if (!['PENDING', 'APPROVED', 'REJECTED'].includes(status)) {
    return res.status(400).json({ status: 'error', message: 'Invalid approval status.' });
  }
  try {
    const filter = status === 'APPROVED'
      ? { $or: [{ approvalStatus: 'APPROVED' }, { approvalStatus: { $exists: false } }] }
      : { approvalStatus: status };
    const schools = await School.find(filter)
      .select('_id name schoolCode address contactEmail contactPhone approvalStatus createdAt approvalHistory')
      .sort({ createdAt: -1, _id: 1 }).lean();
    return res.status(200).json({
      status: 'success',
      schools: schools.map((school) => ({
        id: school._id.toString(), name: school.name, schoolCode: school.schoolCode,
        address: school.address, contactEmail: school.contactEmail, contactPhone: school.contactPhone,
        approvalStatus: school.approvalStatus || 'APPROVED', createdAt: school.createdAt,
        approvalHistory: school.approvalHistory || [],
      })),
    });
  } catch (error) {
    console.error('School approval list failed:', error);
    const failure = new Error('Unable to retrieve school approvals.');
    failure.statusCode = 500;
    return next(failure);
  }
}

async function decideSchoolApproval(req, res, next) {
  const { decision, reason } = req.body || {};
  if (!['APPROVED', 'REJECTED'].includes(decision) ||
    (reason !== undefined && (typeof reason !== 'string' || reason.trim().length > 500)) ||
    (decision === 'REJECTED' && !reason?.trim())) {
    return res.status(400).json({ status: 'error', message: 'Provide a valid approval decision and rejection reason.' });
  }
  if (!/^[a-f\d]{24}$/i.test(req.params.schoolId || '')) {
    return res.status(400).json({ status: 'error', message: 'Invalid school ID.' });
  }
  try {
    const linkedApplication = await SchoolApplication.findOne({ schoolId: req.params.schoolId }).select('_id').lean();
    if (linkedApplication) {
      return res.status(409).json({ status: 'error', message: 'Use the school application decision endpoint for registered applications.' });
    }
    const actedAt = new Date();
    const metadata = decision === 'APPROVED'
      ? { approvalStatus: decision, approvedAt: actedAt, approvedBy: req.user.id, rejectedAt: undefined, rejectedBy: undefined, rejectionReason: undefined }
      : { approvalStatus: decision, rejectedAt: actedAt, rejectedBy: req.user.id, rejectionReason: reason.trim(), approvedAt: undefined, approvedBy: undefined };
    const school = await School.findOneAndUpdate(
      { _id: req.params.schoolId, approvalStatus: 'PENDING' },
      { $set: metadata, $push: { approvalHistory: { decision, reason: reason?.trim(), actedBy: req.user.id, actedAt } } },
      { new: true, runValidators: true }
    ).select('_id name schoolCode approvalStatus approvalHistory').lean();
    if (!school) {
      return res.status(409).json({ status: 'error', message: 'School is not pending approval.' });
    }
    return res.status(200).json({ status: 'success', school: { id: school._id.toString(), name: school.name, schoolCode: school.schoolCode, approvalStatus: school.approvalStatus, approvalHistory: school.approvalHistory } });
  } catch (error) {
    console.error('School approval decision failed:', error);
    const failure = new Error('Unable to update school approval.');
    failure.statusCode = 500;
    return next(failure);
  }
}

function dateKeyInKolkata(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const dateParts = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${dateParts.year}-${dateParts.month}-${dateParts.day}`;
}

function shiftDateKey(dateKey, amount) {
  const [year, month, day] = dateKey.split('-').map(Number);
  const shifted = new Date(Date.UTC(year, month - 1, day + amount));
  return shifted.toISOString().slice(0, 10);
}

function utcDateStart(dateKey) {
  return new Date(`${dateKey}T00:00:00.000Z`);
}

function attendanceRate(present, total) {
  return total > 0 ? Math.round((present / total) * 1000) / 10 : 0;
}

function safeError(next, error) {
  console.error('Super Admin overview query failed:', error);
  const result = new Error('Unable to retrieve platform overview.');
  result.statusCode = 500;
  return next(result);
}

async function getPlatformOverview(req, res, next) {
  try {
    const today = dateKeyInKolkata();
    const firstDay = shiftDateKey(today, -6);
    const tomorrow = shiftDateKey(today, 1);

    const [
      totalSchools,
      activeSchools,
      totalTeachers,
      activeTeachers,
      totalStudents,
      activeStudents,
      attendanceByDay,
      recentSchools,
    ] = await Promise.all([
      School.countDocuments({}),
      School.countDocuments({ isActive: true }),
      User.countDocuments({ role: ROLES.TEACHER }),
      User.countDocuments({ role: ROLES.TEACHER, isActive: true }),
      Student.countDocuments({}),
      Student.countDocuments({ isActive: true }),
      Attendance.aggregate([
        {
          $match: {
            date: { $gte: utcDateStart(firstDay), $lt: utcDateStart(tomorrow) },
          },
        },
        {
          $group: {
            _id: { $dateToString: { format: '%Y-%m-%d', date: '$date', timezone: 'UTC' } },
            total: { $sum: 1 },
            present: { $sum: { $cond: [{ $eq: ['$status', 'PRESENT'] }, 1, 0] } },
            absent: { $sum: { $cond: [{ $eq: ['$status', 'ABSENT'] }, 1, 0] } },
          },
        },
        { $sort: { _id: 1 } },
      ]),
      School.aggregate([
        { $sort: { createdAt: -1, _id: 1 } },
        { $limit: 8 },
        {
          $lookup: {
            from: Student.collection.name,
            localField: '_id',
            foreignField: 'schoolId',
            pipeline: [{ $match: { isActive: true } }, { $count: 'count' }],
            as: 'studentTotals',
          },
        },
        {
          $project: {
            _id: 1,
            name: 1,
            schoolCode: 1,
            isActive: 1,
            createdAt: 1,
            studentCount: { $ifNull: [{ $arrayElemAt: ['$studentTotals.count', 0] }, 0] },
          },
        },
      ]),
    ]);

    const attendanceMap = new Map(attendanceByDay.map((entry) => [entry._id, entry]));
    const last7Days = Array.from({ length: 7 }, (_, index) => {
      const date = shiftDateKey(firstDay, index);
      const entry = attendanceMap.get(date);
      const total = entry?.total || 0;
      const present = entry?.present || 0;
      return {
        date,
        total,
        present,
        absent: entry?.absent || 0,
        rate: attendanceRate(present, total),
      };
    });
    const todayAttendance = last7Days[6];

    return res.status(200).json({
      status: 'success',
      overview: {
        schools: {
          total: totalSchools,
          active: activeSchools,
          inactive: Math.max(0, totalSchools - activeSchools),
        },
        teachers: { total: totalTeachers, active: activeTeachers },
        students: { total: totalStudents, active: activeStudents },
        attendance: {
          today: todayAttendance,
          last7Days,
        },
        recentSchools: recentSchools.map((school) => ({
          id: school._id.toString(),
          name: school.name,
          schoolCode: school.schoolCode,
          isActive: school.isActive === true,
          studentCount: school.studentCount || 0,
          createdAt: school.createdAt ? school.createdAt.toISOString() : null,
        })),
      },
    });
  } catch (error) {
    return safeError(next, error);
  }
}

module.exports = { decideSchoolApproval, getPlatformOverview, listSchoolApprovals };
