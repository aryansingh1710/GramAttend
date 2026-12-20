const mongoose = require('mongoose');

const parentChildSchema = new mongoose.Schema(
  {
    parentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    studentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Student',
      required: true,
    },
    schoolId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'School',
      required: true,
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    linkedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    linkedAt: {
      type: Date,
      default: Date.now,
    },
    unlinkedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },
    unlinkedAt: {
      type: Date,
    },
  },
  { timestamps: true }
);

// Each student can have at most one active parent account; a parent can link to many students.
parentChildSchema.index(
  { studentId: 1 },
  { unique: true, partialFilterExpression: { isActive: true } }
);
parentChildSchema.index({ parentId: 1, schoolId: 1, isActive: 1 });

module.exports = mongoose.models.ParentChild ||
  mongoose.model('ParentChild', parentChildSchema);
