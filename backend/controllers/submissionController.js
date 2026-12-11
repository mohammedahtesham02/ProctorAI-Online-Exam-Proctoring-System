const Submission = require('../models/Submission');
const Question = require('../models/Question');
const Exam = require('../models/Exam');
const { canAccessSubmission, canAccessExam } = require('../utils/access');

// @route  POST /api/submissions/start
// @access Private (student)
// Creates the submission doc when a student begins an exam
exports.startExam = async (req, res) => {
  try {
    const { examId } = req.body;

    const exam = await Exam.findById(examId);
    if (!exam) {
      return res.status(404).json({ success: false, message: 'Exam not found' });
    }

    // Eligibility: the student must be on the exam's allowed list.
    const allowed = (exam.allowedStudents || []).some((id) => id.toString() === req.user._id.toString());
    if (!allowed) {
      return res.status(403).json({ success: false, message: 'You are not assigned to this exam' });
    }

    const existing = await Submission.findOne({ exam: examId, student: req.user._id });
    if (existing) {
      if (existing.status !== 'in-progress') {
        return res.status(400).json({ success: false, message: 'Exam already submitted' });
      }
      return res.status(200).json({ success: true, submission: existing, message: 'Resuming existing attempt' });
    }

    // Schedule: new attempts may only begin while the exam is open.
    const now = new Date();
    if (!['scheduled', 'ongoing'].includes(exam.status)) {
      return res.status(403).json({ success: false, message: 'This exam is not open' });
    }
    if (now < exam.startTime) {
      return res.status(403).json({ success: false, message: 'This exam has not started yet' });
    }
    if (now > exam.endTime) {
      return res.status(403).json({ success: false, message: 'This exam has ended' });
    }

    const submission = await Submission.create({
      exam: examId,
      student: req.user._id,
      startTime: new Date(),
      status: 'in-progress',
    });

    res.status(201).json({ success: true, submission });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// @route  PUT /api/submissions/:id/answer
// @access Private (student)
// Save/update a single answer as the student progresses (autosave)
exports.saveAnswer = async (req, res) => {
  try {
    const { questionId, answerGiven } = req.body;
    const submission = await Submission.findById(req.params.id);

    if (!submission) {
      return res.status(404).json({ success: false, message: 'Submission not found' });
    }
    if (submission.student.toString() !== req.user._id.toString()) {
      return res.status(403).json({ success: false, message: 'Not your submission' });
    }
    if (submission.status !== 'in-progress') {
      return res.status(400).json({ success: false, message: 'Exam already submitted' });
    }

    const existingAnswerIndex = submission.answers.findIndex(
      (a) => a.question.toString() === questionId
    );

    if (existingAnswerIndex > -1) {
      submission.answers[existingAnswerIndex].answerGiven = answerGiven;
    } else {
      submission.answers.push({ question: questionId, answerGiven });
    }

    await submission.save();
    res.status(200).json({ success: true, submission });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

const MAX_WORDS = 2;

const normalize = (s) =>
  (s || '').toString().trim().toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');

const levenshtein = (a, b) => {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)
      );
  return dp[a.length][b.length];
};

const isAnswerCorrect = (question, answerGiven) => {
  // MCQ and true/false keep the original exact comparison, unchanged
  if (question.questionType !== 'short-answer') {
    const key = (question.correctAnswer || '').trim().toLowerCase();
    const given = (answerGiven || '').trim().toLowerCase();
    return key !== '' && key === given;
  }
  // Short answer: accepted list separated by |
  const given = normalize(answerGiven);
  if (!given) return false;
  const keys = (question.correctAnswer || '').split('|').map(normalize).filter(Boolean);
  if (keys.length === 0) return false; // no answer key means no marks, never free marks
  return keys.some((k) => k === given || (k.length >= 6 && levenshtein(k, given) <= 1));
};

// Shared scoring logic used by both manual and auto submit
const scoreSubmission = async (submission) => {
  const questions = await Question.find({ _id: { $in: submission.answers.map((a) => a.question) } });
  let score = 0;

  submission.answers = submission.answers.map((ans) => {
    const question = questions.find((q) => q._id.toString() === ans.question.toString());
    if (!question) return ans;
    
    const isCorrect = isAnswerCorrect(question, ans.answerGiven);
    const marksAwarded = isCorrect ? question.marks : 0;
    score += marksAwarded;

    return { ...ans.toObject(), isCorrect, marksAwarded };
  });

  submission.score = score;
  return submission;
};

// @route  PUT /api/submissions/:id/submit
// @access Private (student)
exports.submitExam = async (req, res) => {
  try {
    const submission = await Submission.findById(req.params.id);
    if (!submission) {
      return res.status(404).json({ success: false, message: 'Submission not found' });
    }
    if (submission.student.toString() !== req.user._id.toString()) {
      return res.status(403).json({ success: false, message: 'Not your submission' });
    }

    await scoreSubmission(submission);
    submission.status = 'submitted';
    submission.submitTime = new Date();
    await submission.save();

    res.status(200).json({ success: true, submission });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// Called internally (e.g. by violation controller) when a student
// exceeds the allowed violation limit for an exam
exports.autoSubmitExam = async (submissionId) => {
  const submission = await Submission.findById(submissionId);
  if (!submission || submission.status !== 'in-progress') return submission;

  await scoreSubmission(submission);
  submission.status = 'auto-submitted';
  submission.submitTime = new Date();
  submission.flaggedForReview = true;
  await submission.save();

  return submission;
};

// @route  GET /api/submissions/exam/:examId
// @access Private (teacher, admin) - view all submissions for an exam
exports.getSubmissionsByExam = async (req, res) => {
  try {
    if (!(await canAccessExam(req.user, req.params.examId))) {
      return res.status(403).json({ success: false, message: 'Not authorized to view this exam\'s submissions' });
    }
    const submissions = await Submission.find({ exam: req.params.examId }).populate(
      'student',
      'name email studentId'
    );
    res.status(200).json({ success: true, count: submissions.length, submissions });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// @route  GET /api/submissions/:id
// @access Private
exports.getSubmissionById = async (req, res) => {
  try {
    const submission = await Submission.findById(req.params.id)
      .populate('student', 'name email studentId')
      .populate('exam', 'title subject totalMarks');

    if (!submission) {
      return res.status(404).json({ success: false, message: 'Submission not found' });
    }
    if (!(await canAccessSubmission(req.user, submission))) {
      return res.status(403).json({ success: false, message: 'Not authorized to view this submission' });
    }

    res.status(200).json({ success: true, submission });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// @route  GET /api/submissions/my
// @access Private (student)
exports.getMySubmissions = async (req, res) => {
  try {
    const submissions = await Submission.find({ student: req.user._id })
      .populate('exam', 'title subject totalMarks')
      .sort({ createdAt: -1 });

    res.status(200).json({ success: true, count: submissions.length, submissions });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};
