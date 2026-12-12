const express = require('express');
const router = express.Router();
const {
  logViolation,
  getViolationsBySubmission,
  getViolationsByExam,
} = require('../controllers/violationController');
const { uploadEvidence, getEvidence, reportEvidenceFailure } = require('../controllers/evidenceController');
const { protect, authorize } = require('../middleware/auth');

router.use(protect);

router.post('/', authorize('student'), logViolation);
router.post('/:id/screenshot', authorize('student'), uploadEvidence);
router.post('/:id/screenshot-failed', authorize('student'), reportEvidenceFailure);
router.get('/:id/screenshot', getEvidence);
router.get('/submission/:submissionId', getViolationsBySubmission);
router.get('/exam/:examId', authorize('teacher', 'admin'), getViolationsByExam);

module.exports = router;
