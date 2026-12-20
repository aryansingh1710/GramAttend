const mongoose = require('mongoose');
const { ROLES } = require('../constants/roles');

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
  // Strip spaces, hyphens, and parentheses while preserving an optional leading '+'
  return trimmed.replace(/[\s\-()]/g, '');
}

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Name is required'],
      trim: true,
    },
    email: {
      type: String,
      set: normalizeEmail,
      unique: true,
      sparse: true,
      match: [/^\S+@\S+\.\S+$/, 'Please provide a valid email address'],
    },
    phone: {
      type: String,
      set: normalizePhone,
      unique: true,
      sparse: true,
      // Accepts 10 to 15 digits with an optional leading '+' (no country code assumed)
      match: [/^\+?[1-9]\d{9,14}$/, 'Please provide a valid phone number'],
    },
    password: {
      type: String,
      required: [true, 'Password is required'],
      select: false,
    },
    role: {
      type: String,
      required: [true, 'Role is required'],
      enum: [ROLES.SUPER_ADMIN, ROLES.SCHOOL_ADMIN, ROLES.ADMIN, ROLES.TEACHER, ROLES.PARENT],
    },
    schoolId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'School',
      required: [function () { return this.role !== ROLES.SUPER_ADMIN; }, 'schoolId is required'],
    },
    assignedClasses: {
      type: [
        {
          type: mongoose.Schema.Types.ObjectId,
          ref: 'Class',
        },
      ],
      default: [],
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    mustChangePassword: {
      type: Boolean,
      default: false,
    },
    isActivated: { type: Boolean, default: true },
    activatedAt: { type: Date },
    activationTokenHash: { type: String, select: false },
    activationTokenExpiresAt: { type: Date, select: false },
    activationGeneration: { type: Number, default: 0 },
    tokenVersion: {
      type: Number,
      default: 0,
    },
  },
  {
    timestamps: true,
  }
);

userSchema.index({ role: 1, isActive: 1 });
userSchema.index({ activationTokenHash: 1 }, { unique: true, sparse: true });

userSchema.pre('validate', function () {
  if (this.role === ROLES.SUPER_ADMIN) {
    if (this.schoolId) {
      this.invalidate('schoolId', 'Super Admin accounts cannot be assigned to a school.');
    }
    if (Array.isArray(this.assignedClasses) && this.assignedClasses.length > 0) {
      this.invalidate('assignedClasses', 'Super Admin accounts cannot be assigned to classes.');
    }
  }

  if (!this.email && !this.phone) {
    this.invalidate('email', 'At least one of email or phone must be provided.');
    this.invalidate('phone', 'At least one of email or phone must be provided.');
  }
});

module.exports = mongoose.models.User || mongoose.model('User', userSchema);
