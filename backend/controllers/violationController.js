const ViolationLog = require('../models/ViolationLog');
const Submission = require('../models/Submission');
const Exam = require('../models/Exam');
const { autoSubmitExam } = require('./submissionController');
const { canAccessSubmission, canAccessExam } = require('../utils/access');

const SEVERITY_WEIGHTS = { low: 5, medium: 10, high: 20 };

// Severity is decided by the server from the violation type; any value sent by the client is ignored.
const SEVERITY_BY_TYPE = {
  'fullscreen-exit': 'high',
  'no-face-detected': 'high',
  'multiple-faces-detected': 'high',
  'tab-switch': 'medium',
  'mobile-phone-detected': 'medium',
  'book-detected': 'medium',
  'noise-detected': 'medium',
  'device-disconnected': 'medium',
  'window-blur': 'low',
  'right-click': 'low',
  'copy-paste-attempt': 'low',
};

// @route  POST /api/violations
// @access Private (student - called by frontend proctoring code in real time)
exports.logViolation = async (req, res) => {
  try {
    const { submissionId, violationType, notes } = req.body; // screenshotUrl is set only by the server

    if (!SEVERITY_BY_TYPE[violationType]) {
      return res.status(400).json({ success: false, message: 'Unknown violation type' });
    }

    // The submission must exist, belong to this student and still be in progress.
    const current = await Submission.findById(submissionId);
    if (!current) {
      return res.status(404).json({ success: false, message: 'Submission not found' });
    }
    if (current.student.toString() !== req.user._id.toString()) {
      return res.status(403).json({ success: false, message: 'Not your submission' });
    }
    if (current.status !== 'in-progress') {
      return res.status(409).json({ success: false, message: 'Submission is already closed' });
    }
    const examId = current.exam; // taken from the submission, not from the request body

    const violation = await ViolationLog.create({
      exam: examId,
      student: req.user._id,
      submission: submissionId,
      violationType,
      severity: SEVERITY_BY_TYPE[violationType],
      notes,
    });

    // update running violation count + cheating percentage on the submission
    const allViolations = await ViolationLog.find({ submission: submissionId });
    const rawScore = allViolations.reduce((sum, v) => sum + (SEVERITY_WEIGHTS[v.severity] || 10), 0);
    const cheatingPercentage = Math.min(100, rawScore);

    const submission = await Submission.findByIdAndUpdate(
      submissionId,
      {
        violationCount: allViolations.length,
        cheatingPercentage,
        flaggedForReview: cheatingPercentage >= 50, // flag once it crosses halfway
      },
      { new: true }
    );

    // check exam's auto-submit rule
    const exam = await Exam.findById(examId);
    let autoSubmitted = false;

    if (
      exam?.proctoringSettings?.autoSubmitOnViolationLimit &&
      allViolations.length >= (exam.proctoringSettings.tabSwitchLimit || 3)
    ) {
      await autoSubmitExam(submissionId);
      autoSubmitted = true;
    }

    res.status(201).json({
      success: true,
      violation,
      violationCount: allViolations.length,
      cheatingPercentage,
      autoSubmitted,
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// @route  GET /api/violations/submission/:submissionId
// @access Private (teacher, admin, or the student who owns it)
exports.getViolationsBySubmission = async (req, res) => {
  try {
    const submission = await Submission.findById(req.params.submissionId);
    if (!submission) {
      return res.status(404).json({ success: false, message: 'Submission not found' });
    }
    if (!(await canAccessSubmission(req.user, submission))) {
      return res.status(403).json({ success: false, message: 'Not authorized to view these violations' });
    }
    const violations = await ViolationLog.find({ submission: req.params.submissionId }).sort({
      timestamp: 1,
    });
    res.status(200).json({ success: true, count: violations.length, violations });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// @route  GET /api/violations/exam/:examId
// @access Private (teacher, admin) - overview of all violations for an exam
exports.getViolationsByExam = async (req, res) => {
  try {
    if (!(await canAccessExam(req.user, req.params.examId))) {
      return res.status(403).json({ success: false, message: 'Not authorized to view this exam\'s violations' });
    }
    const violations = await ViolationLog.find({ exam: req.params.examId })
      .populate('student', 'name studentId')
      .sort({ timestamp: -1 });
    res.status(200).json({ success: true, count: violations.length, violations });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};
