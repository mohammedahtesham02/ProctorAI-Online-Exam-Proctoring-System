const mongoose = require('mongoose');

// Screenshot evidence for a single violation. Stored separately from ViolationLog so
// that listing violations never loads image bytes.
// Evidence auto-expires after EVIDENCE_RETENTION_DAYS (default 90; set 0 to keep forever).
const retentionDays = parseInt(process.env.EVIDENCE_RETENTION_DAYS ?? '90', 10);

const evidenceSchema = new mongoose.Schema(
  {
    violation: { type: mongoose.Schema.Types.ObjectId, ref: 'ViolationLog', required: true, unique: true },
    submission: { type: mongoose.Schema.Types.ObjectId, ref: 'Submission', required: true, index: true },
    exam: { type: mongoose.Schema.Types.ObjectId, ref: 'Exam', required: true },
    student: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    contentType: { type: String, default: 'image/jpeg' },
    size: { type: Number, required: true },
    data: { type: Buffer, required: true, select: false },
  },
  { timestamps: true }
);

if (retentionDays > 0) {
  evidenceSchema.index({ createdAt: 1 }, { expireAfterSeconds: retentionDays * 86400 });
}

module.exports = mongoose.model('ViolationEvidence', evidenceSchema);
