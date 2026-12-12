const Report = require('../models/Report');
const Submission = require('../models/Submission');
const ViolationLog = require('../models/ViolationLog');
const Question = require('../models/Question');
const ViolationEvidence = require('../models/ViolationEvidence');
const sendEmail = require('../utils/sendEmail');
const { buildReportPdf } = require('../utils/reportPdf');
const { canAccessSubmission, canAccessExam } = require('../utils/access');

const escapeHtml = (v) =>
  String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_RECIPIENTS = 5;

// @route  POST /api/reports/generate/:submissionId
// @access Private (teacher, admin)
exports.generateReport = async (req, res) => {
  try {
    const submission = await Submission.findById(req.params.submissionId)
      .populate('student', 'name email studentId')
      .populate('exam', 'title totalMarks');

    if (!submission) {
      return res.status(404).json({ success: false, message: 'Submission not found' });
    }

    // Admins may report on anything; a teacher only on submissions of exams they created.
    if (!(await canAccessSubmission(req.user, submission))) {
      return res.status(403).json({ success: false, message: 'You are not allowed to generate a report for this submission' });
    }

    const totalQuestions = submission.answers.length;
    const correctAnswers = submission.answers.filter((a) => a.isCorrect).length;

    let finalStatus = 'clean';
    if (submission.cheatingPercentage >= 50) finalStatus = 'disqualified';
    else if (submission.cheatingPercentage >= 20) finalStatus = 'flagged';

    const report = await Report.create({
      exam: submission.exam._id,
      student: submission.student._id,
      submission: submission._id,
      summary: {
        totalQuestions,
        correctAnswers,
        score: submission.score,
        totalMarks: submission.exam.totalMarks,
        violationCount: submission.violationCount,
        cheatingPercentage: submission.cheatingPercentage,
        finalStatus,
      },
      generatedBy: req.user._id,
    });

    res.status(201).json({ success: true, report });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// @route  POST /api/reports/:id/email   body: { recipientEmails?: string[] }
// @access Private (admin, or the teacher who created the exam)
// Sends the report PDF through the Resend HTTPS API. Every failure path returns a response.
exports.emailReport = async (req, res) => {
  try {
    const report = await Report.findById(req.params.id)
      .populate('student', 'name email studentId')
      .populate('exam', 'title createdBy');

    if (!report || !report.student || !report.exam) {
      return res.status(404).json({ success: false, message: 'Report not found' });
    }

    // Authorisation: admins, or the teacher who owns the exam (same rule as generateReport)
    if (!(await canAccessExam(req.user, report.exam._id))) {
      return res.status(403).json({ success: false, message: 'You are not allowed to email this report' });
    }

    // Recipients: validated, de-duplicated. Default is the student's own address, exactly as
    // before this change. Callers can override with { recipientEmails: [...] } (max 5).
    // Note: with Resend's test sender (onboarding@resend.dev) only your own Resend account
    // address is accepted - verify a domain in Resend before emailing students.
    const requested = Array.isArray(req.body?.recipientEmails) ? req.body.recipientEmails : [];
    const cleaned = [...new Set(requested.map((e) => String(e).trim().toLowerCase()).filter(Boolean))];
    if (cleaned.some((e) => !EMAIL_RE.test(e))) {
      return res.status(400).json({ success: false, message: 'One or more recipient emails are invalid' });
    }
    if (cleaned.length > MAX_RECIPIENTS) {
      return res.status(400).json({ success: false, message: `At most ${MAX_RECIPIENTS} recipients are allowed` });
    }
    const recipients = cleaned.length ? cleaned : [report.student.email];

    // Build the PDF (summary, violation timeline and up to 6 evidence screenshots)
    const violations = await ViolationLog.find({ submission: report.submission }).sort({ timestamp: 1 }).lean();
    const evidenceDocs = await ViolationEvidence.find({ submission: report.submission }).select('+data violation');
    const evidence = new Map(evidenceDocs.map((e) => [String(e.violation), e.data]));

    const pdf = await buildReportPdf({ report, student: report.student, exam: report.exam, violations, evidence });
    const safeName = String(report.student.name).replace(/[^a-z0-9]+/gi, '_').slice(0, 40) || 'student';

    const s = report.summary;
    const html = `
      <h2>Exam Report: ${escapeHtml(report.exam.title)}</h2>
      <p><strong>Student:</strong> ${escapeHtml(report.student.name)}</p>
      <p><strong>Score:</strong> ${s.score} / ${s.totalMarks}</p>
      <p><strong>Correct Answers:</strong> ${s.correctAnswers} / ${s.totalQuestions}</p>
      <p><strong>Violations Detected:</strong> ${s.violationCount}</p>
      <p><strong>Cheating Percentage (rule-based indicator):</strong> ${s.cheatingPercentage}%</p>
      <p><strong>Status:</strong> ${escapeHtml(String(s.finalStatus).toUpperCase())}</p>
      <p>The full report, including the violation timeline and screenshots, is attached as a PDF.
      Violation events are signals for human review, not proof of misconduct.</p>
    `;

    await sendEmail({
      to: recipients,
      subject: `Exam Report - ${report.exam.title}`,
      html,
      attachments: [{ filename: `exam-report-${safeName}.pdf`, content: pdf }],
    });

    report.emailSent = true;
    report.emailSentAt = new Date();
    report.recipientEmails = recipients;
    await report.save();

    res.status(200).json({ success: true, message: 'Report emailed successfully', report });
  } catch (error) {
    if (error.name === 'EmailError') {
      console.error('Report email failed:', error.message);
      return res.status(error.status || 502).json({ success: false, message: error.message });
    }
    console.error('Report email error:', error.message);
    res.status(500).json({ success: false, message: 'Could not send the report email' });
  }
};

// @route  GET /api/reports/exam/:examId
// @access Private (teacher, admin)
exports.getReportsByExam = async (req, res) => {
  try {
    if (!(await canAccessExam(req.user, req.params.examId))) {
      return res.status(403).json({ success: false, message: 'You are not allowed to view reports for this exam' });
    }
    const reports = await Report.find({ exam: req.params.examId }).populate('student', 'name email studentId');
    res.status(200).json({ success: true, count: reports.length, reports });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};
