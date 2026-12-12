const mongoose = require('mongoose');

const correctionLogSchema = new mongoose.Schema(
  {
    previousStatus: {
      type: String,
      required: true,
      enum: ['PRESENT', 'ABSENT'],
    },
    newStatus: {
      type: String,
      required: true,
      enum: ['PRESENT', 'ABSENT'],
    },
    correctedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    correctedAt: {
      type: Date,
      required: true,
    },
    reason: {
      type: String,
      required: [true, 'Correction reason is required'],
      trim: true,
    },
  },
  { _id: false }
);

const attendanceSchema = new mongoose.Schema(
  {
    clientRecordId: {
      type: String,
      required: [true, 'clientRecordId is required'],
      trim: true,
      match: [
        /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
        'clientRecordId must be a valid UUID v4',
      ],
    },
    schoolId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'School',
      required: [true, 'schoolId is required'],
    },
    studentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Student',
      required: [true, 'studentId is required'],
    },
    classId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Class',
      required: [true, 'classId is required'],
    },
    date: {
      type: Date,
      required: [true, 'date is required'],
    },
    status: {
      type: String,
      required: [true, 'status is required'],
      enum: ['PRESENT', 'ABSENT'],
    },
    markedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'markedBy is required'],
    },
    markedAt: {
      type: Date,
    },
    syncedAt: {
      type: Date,
    },
    correctionLogs: {
      type: [correctionLogSchema],
      default: [],
    },
  },
  {
    timestamps: true,
  }
);

attendanceSchema.index({ clientRecordId: 1 }, { unique: true });
attendanceSchema.index({ schoolId: 1, studentId: 1, date: 1 }, { unique: true });
attendanceSchema.index({ date: 1, status: 1 });

module.exports =
  mongoose.models.Attendance || mongoose.model('Attendance', attendanceSchema);
