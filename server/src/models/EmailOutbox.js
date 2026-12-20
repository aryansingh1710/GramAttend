const mongoose = require('mongoose');

const emailOutboxSchema = new mongoose.Schema({
  idempotencyKey: { type: String, required: true, unique: true },
  applicationId: { type: mongoose.Schema.Types.ObjectId, ref: 'SchoolApplication', required: true, index: true },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  purpose: { type: String, enum: ['ADMIN_ACTIVATION', 'APPLICANT_VERIFICATION'], default: 'ADMIN_ACTIVATION', index: true },
  to: { type: String, required: true, lowercase: true, trim: true },
  generation: { type: Number, required: true },
  tokenCiphertext: { type: String, required: true, select: false },
  tokenIv: { type: String, required: true, select: false },
  tokenTag: { type: String, required: true, select: false },
  status: { type: String, enum: ['PENDING', 'PROCESSING', 'RETRYING', 'SENT', 'CANCELLED', 'FAILED'], default: 'PENDING', index: true },
  attempts: { type: Number, default: 0 },
  nextAttemptAt: { type: Date, default: Date.now },
  leaseExpiresAt: { type: Date },
  acceptedAt: { type: Date },
  lastErrorCode: { type: String },
}, { timestamps: true });

emailOutboxSchema.index({ status: 1, nextAttemptAt: 1, createdAt: 1 });

module.exports = mongoose.models.EmailOutbox || mongoose.model('EmailOutbox', emailOutboxSchema);
