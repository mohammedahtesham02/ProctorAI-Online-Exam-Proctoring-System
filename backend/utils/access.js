const Exam = require('../models/Exam');

const idOf = (v) => String((v && v._id) || v);

// True if `user` may read the given submission:
//  - admin: always
//  - student: only their own submission
//  - teacher: only submissions of exams they created
exports.canAccessSubmission = async (user, submission) => {
  if (!user || !submission) return false;
  if (user.role === 'admin') return true;
  if (user.role === 'student') return idOf(submission.student) === String(user._id);
  if (user.role === 'teacher') {
    const exam = await Exam.findById(idOf(submission.exam)).select('createdBy');
    return !!exam && String(exam.createdBy) === String(user._id);
  }
  return false;
};

// True if `user` may read results/violations for the given exam id (teacher: own exams only).
exports.canAccessExam = async (user, examId) => {
  if (!user) return false;
  if (user.role === 'admin') return true;
  if (user.role !== 'teacher') return false;
  const exam = await Exam.findById(examId).select('createdBy');
  return !!exam && String(exam.createdBy) === String(user._id);
};
