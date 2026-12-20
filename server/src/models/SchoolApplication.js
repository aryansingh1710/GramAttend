const mongoose = require('mongoose');

const snapshotSchema = new mongoose.Schema({
  submittedAt: { type: Date, required: true },
  school: {
    name: { type: String, required: true }, address: { type: String, required: true },
    contactEmail: { type: String, required: true }, contactPhone: { type: String, required: true },
  },
  initialAdmin: { name: { type: String, required: true }, email: { type: String, required: true }, phone: { type: String, required: true } },
}, { _id: false });

const reviewSchema = new mongoose.Schema({
  decision: { type: String, enum: ['APPROVED', 'REJECTED'], required: true },
  actorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  actedAt: { type: Date, required: true },
  reason: { type: String, trim: true, maxlength: 500 },
  submissionNumber: { type: Number, required: true },
}, { _id: false });

const schoolApplicationSchema = new mongoose.Schema({
  referenceId: { type: String, required: true, uppercase: true, unique: true, index: true },
  schoolContactKey: { type: String, required: true, unique: true, select: false },
  schoolId: { type: mongoose.Schema.Types.ObjectId, ref: 'School', required: true, unique: true, index: true },
  initialAdminId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true, index: true },
  submittedAt: { type: Date, required: true },
  submissionHistory: { type: [snapshotSchema], default: [] },
  reviewHistory: { type: [reviewSchema], default: [] },
  activationGeneration: { type: Number, default: 0 },
  activationDeliveryStatus: { type: String, enum: ['NOT_SENT', 'PENDING', 'SENT', 'RETRYING', 'FAILED'], default: 'NOT_SENT' },
  activationDeliveryUpdatedAt: { type: Date },
}, { timestamps: true });

module.exports = mongoose.models.SchoolApplication || mongoose.model('SchoolApplication', schoolApplicationSchema);
