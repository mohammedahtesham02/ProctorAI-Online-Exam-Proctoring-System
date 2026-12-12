const mongoose = require('mongoose');

const violationLogSchema = new mongoose.Schema(
  {
    exam: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Exam',
      required: true,
    },
    student: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    submission: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Submission',
      required: true,
    },
    violationType: {
      type: String,
      enum: [
        'tab-switch',
        'fullscreen-exit',
        'no-face-detected',
        'multiple-faces-detected',
        'copy-paste-attempt',
        'right-click',
        'window-blur',
        'noise-detected',
        'device-disconnected',
        'mobile-phone-detected',
        'book-detected',
      ],
      required: true,
    },
    severity: {
      type: String,
      enum: ['low', 'medium', 'high'],
      default: 'medium',
    },
    timestamp: {
      type: Date,
      default: Date.now,
    },
    screenshotUrl: {
      type: String, // optional captured frame at time of violation
      default: '',
    },
    // Set by the server: 'captured' when a screenshot was stored, 'failed' when the browser
    // reported that it could not capture/upload one (screenshotNote says why).
    screenshotStatus: {
      type: String,
      enum: ['captured', 'failed'],
    },
    screenshotNote: {
      type: String,
      default: '',
    },
    notes: {
      type: String,
      default: '',
    },
  },
  { timestamps: true }
);

// Index for fast lookups when calculating cheating % per submission
violationLogSchema.index({ submission: 1 });
violationLogSchema.index({ exam: 1, student: 1 });

module.exports = mongoose.model('ViolationLog', violationLogSchema);
