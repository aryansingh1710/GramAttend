const mongoose = require('mongoose');

const applicantAuthorizationSchema = new mongoose.Schema({
  applicationId: { type: mongoose.Schema.Types.ObjectId, ref: 'SchoolApplication', required: true, unique: true, index: true },
  initialAdminId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  verificationTokenHash: { type: String, select: false },
  verificationExpiresAt: { type: Date },
  verificationGeneration: { type: Number, default: 0 },
  verifiedAt: { type: Date },
  sessionTokenHash: { type: String, select: false },
  sessionExpiresAt: { type: Date },
  sessionRevokedAt: { type: Date },
}, { timestamps: true });

applicantAuthorizationSchema.index({ verificationTokenHash: 1 }, { unique: true, sparse: true });
applicantAuthorizationSchema.index({ sessionTokenHash: 1 }, { unique: true, sparse: true });

module.exports = mongoose.models.ApplicantAuthorization || mongoose.model('ApplicantAuthorization', applicantAuthorizationSchema);
