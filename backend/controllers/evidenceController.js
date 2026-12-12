const mongoose = require('mongoose');
const ViolationLog = require('../models/ViolationLog');
const ViolationEvidence = require('../models/ViolationEvidence');
const { canAccessSubmission } = require('../utils/access');

const MAX_BYTES = 400 * 1024;          // per screenshot
const MAX_PER_SUBMISSION = 60;         // bounds storage per attempt
const UPLOAD_WINDOW_MS = 10 * 60 * 1000; // screenshot must be uploaded soon after the violation
const PREFIX = 'data:image/jpeg;base64,';

// @route  POST /api/violations/:id/screenshot   body: { image: "data:image/jpeg;base64,..." }
// @access Private (student who owns the violation)
exports.uploadEvidence = async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) {
      return res.status(400).json({ success: false, message: 'Invalid violation id' });
    }

    const violation = await ViolationLog.findById(id).select('student submission exam timestamp');
    if (!violation) return res.status(404).json({ success: false, message: 'Violation not found' });
    if (String(violation.student) !== String(req.user._id)) {
      return res.status(403).json({ success: false, message: 'Not allowed' });
    }
    if (Date.now() - new Date(violation.timestamp).getTime() > UPLOAD_WINDOW_MS) {
      return res.status(400).json({ success: false, message: 'Screenshot upload window has passed' });
    }

    const image = req.body && req.body.image;
    if (typeof image !== 'string' || !image.startsWith(PREFIX)) {
      return res.status(400).json({ success: false, message: 'image must be a JPEG data URL' });
    }
    const buffer = Buffer.from(image.slice(PREFIX.length), 'base64');
    if (buffer.length === 0 || buffer.length > MAX_BYTES) {
      return res.status(413).json({ success: false, message: 'Screenshot is empty or too large' });
    }
    // JPEG magic bytes
    if (!(buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff)) {
      return res.status(400).json({ success: false, message: 'Not a valid JPEG image' });
    }

    const existing = await ViolationEvidence.countDocuments({ submission: violation.submission });
    if (existing >= MAX_PER_SUBMISSION) {
      return res.status(429).json({ success: false, message: 'Evidence limit reached for this attempt' });
    }

    try {
      await ViolationEvidence.create({
        violation: violation._id,
        submission: violation.submission,
        exam: violation.exam,
        student: violation.student,
        size: buffer.length,
        data: buffer,
      });
    } catch (err) {
      if (err.code === 11000) {
        return res.status(409).json({ success: false, message: 'Screenshot already stored' });
      }
      throw err;
    }

    await ViolationLog.updateOne(
      { _id: violation._id },
      { screenshotUrl: `/violations/${violation._id}/screenshot`, screenshotStatus: 'captured', screenshotNote: '' }
    );
    res.status(201).json({ success: true });
  } catch (error) {
    console.error('Evidence upload error:', error.message);
    res.status(500).json({ success: false, message: 'Could not store screenshot' });
  }
};

// @route  GET /api/violations/:id/screenshot
// @access Private (admin, the exam's teacher, or the student who owns it)
exports.getEvidence = async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) {
      return res.status(400).json({ success: false, message: 'Invalid violation id' });
    }

    const violation = await ViolationLog.findById(id).select('student exam submission');
    if (!violation) return res.status(404).json({ success: false, message: 'Violation not found' });

    // Same rule as the rest of the project: admin, the exam's own teacher, or the owning student.
    if (!(await canAccessSubmission(req.user, violation))) {
      return res.status(403).json({ success: false, message: 'Not allowed' });
    }

    const evidence = await ViolationEvidence.findOne({ violation: id }).select('+data contentType size');
    if (!evidence) return res.status(404).json({ success: false, message: 'Screenshot not available' });

    res.set({
      'Content-Type': evidence.contentType,
      'Content-Length': String(evidence.data.length),
      'Cache-Control': 'private, max-age=3600',
      'X-Content-Type-Options': 'nosniff',
    });
    res.status(200).send(evidence.data);
  } catch (error) {
    console.error('Evidence fetch error:', error.message);
    res.status(500).json({ success: false, message: 'Could not load screenshot' });
  }
};

const FAILURE_REASONS = ['capture-timeout', 'capture-error', 'image-too-large', 'upload-failed', 'upload-rejected'];

// @route  POST /api/violations/:id/screenshot-failed   body: { reason }
// @access Private (student who owns the violation)
// The browser calls this when it could not capture or upload the screenshot, so that the
// teacher sees WHY evidence is missing instead of nothing.
exports.reportEvidenceFailure = async (req, res) => {
  try {
    const { id } = req.params;
    const reason = req.body && req.body.reason;
    if (!mongoose.isValidObjectId(id)) {
      return res.status(400).json({ success: false, message: 'Invalid violation id' });
    }
    if (!FAILURE_REASONS.includes(reason)) {
      return res.status(400).json({ success: false, message: 'Unknown failure reason' });
    }

    const violation = await ViolationLog.findById(id).select('student timestamp');
    if (!violation) return res.status(404).json({ success: false, message: 'Violation not found' });
    if (String(violation.student) !== String(req.user._id)) {
      return res.status(403).json({ success: false, message: 'Not allowed' });
    }
    if (Date.now() - new Date(violation.timestamp).getTime() > UPLOAD_WINDOW_MS) {
      return res.status(400).json({ success: false, message: 'Reporting window has passed' });
    }

    // Never overwrite a successful capture.
    await ViolationLog.updateOne(
      { _id: id, screenshotStatus: { $ne: 'captured' } },
      { screenshotStatus: 'failed', screenshotNote: reason }
    );
    res.status(200).json({ success: true });
  } catch (error) {
    console.error('Evidence failure report error:', error.message);
    res.status(500).json({ success: false, message: 'Could not record the failure' });
  }
};
