const mongoose = require('mongoose');

function normalizeEmail(value) {
  if (value === null || value === undefined) return undefined;
  if (typeof value !== 'string') return value;
  const trimmed = value.trim().toLowerCase();
  return trimmed || undefined;
}

function normalizePhone(value) {
  if (value === null || value === undefined) return undefined;
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  return trimmed.replace(/[\s\-()]/g, '');
}

const schoolSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'School name is required'],
      trim: true,
    },
    schoolCode: {
      type: String,
      required: [true, 'School code is required'],
      trim: true,
      uppercase: true,
      unique: true,
    },
    address: {
      type: String,
      trim: true,
    },
    contactEmail: {
      type: String,
      set: normalizeEmail,
      match: [/^\S+@\S+\.\S+$/, 'Please provide a valid contact email'],
    },
    contactPhone: {
      type: String,
      set: normalizePhone,
      match: [/^\+?[1-9]\d{9,14}$/, 'Please provide a valid contact phone'],
    },
    timezone: {
      type: String,
      default: 'Asia/Kolkata',
    },
    approvalStatus: {
      type: String,
      enum: ['PENDING', 'APPROVED', 'REJECTED'],
      // Existing MongoDB documents without this field are treated as approved by the approval listing.
      default: 'PENDING',
      index: true,
    },
    approvalHistory: {
      type: [
        new mongoose.Schema(
          {
            decision: { type: String, enum: ['APPROVED', 'REJECTED'], required: true },
            reason: { type: String, trim: true, maxlength: 500 },
            actedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
            actedAt: { type: Date, required: true },
          },
          { _id: false }
        ),
      ],
      default: [],
    },
    approvedAt: { type: Date },
    approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    rejectedAt: { type: Date },
    rejectedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    rejectionReason: { type: String, trim: true, maxlength: 500 },
    isActive: {
      type: Boolean,
      default: true,
    },
  },
  {
    timestamps: true,
  }
);

module.exports = mongoose.models.School || mongoose.model('School', schoolSchema);
