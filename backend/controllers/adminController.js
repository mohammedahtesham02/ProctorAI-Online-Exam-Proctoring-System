const mongoose = require('mongoose');
const User = require('../models/User');
const Exam = require('../models/Exam');
const Submission = require('../models/Submission');
const ViolationLog = require('../models/ViolationLog');
const AuditLog = require('../models/AuditLog');
const errorLog = require('../utils/errorLog');

const fail = (res, error, label) => {
  console.error(`${label}:`, error.message);
  return res.status(500).json({ success: false, message: `Could not load ${label}` });
};

const toMap = (rows) => Object.fromEntries(rows.map((r) => [r._id ?? 'unknown', r.count]));
const parsePaging = (query, defLimit = 10, maxLimit = 50) => {
  const page = Math.max(1, parseInt(query.page, 10) || 1);
  const limit = Math.min(maxLimit, Math.max(1, parseInt(query.limit, 10) || defLimit));
  return { page, limit, skip: (page - 1) * limit };
};
const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// @route  GET /api/admin/overview
// @access Admin
exports.getOverview = async (req, res) => {
  try {
    const now = new Date();
    const dayAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    const weekStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 6));

    const [
      usersByRole, inactiveUsers, newUsers7d,
      examsByStatus, examsTotal,
      subsByStatus, subsTotal, flaggedSubs, subsPerDay,
      violationsTotal, violationsByType, violationsBySeverity, violations24h,
    ] = await Promise.all([
      User.aggregate([{ $group: { _id: '$role', count: { $sum: 1 } } }]),
      User.countDocuments({ isActive: false }),
      User.countDocuments({ createdAt: { $gte: weekStart } }),
      Exam.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
      Exam.countDocuments(),
      Submission.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
      Submission.countDocuments(),
      Submission.countDocuments({ flaggedForReview: true }),
      Submission.aggregate([
        { $match: { createdAt: { $gte: weekStart } } },
        { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } }, count: { $sum: 1 } } },
      ]),
      ViolationLog.countDocuments(),
      ViolationLog.aggregate([{ $group: { _id: '$violationType', count: { $sum: 1 } } }, { $sort: { count: -1 } }]),
      ViolationLog.aggregate([{ $group: { _id: '$severity', count: { $sum: 1 } } }]),
      ViolationLog.countDocuments({ timestamp: { $gte: dayAgo } }),
    ]);

    // Fill missing days so the chart always has 7 points (UTC days).
    const perDayMap = toMap(subsPerDay);
    const submissionsPerDay = Array.from({ length: 7 }, (_, i) => {
      const d = new Date(weekStart.getTime() + i * 86400000).toISOString().slice(0, 10);
      return { date: d, count: perDayMap[d] || 0 };
    });

    const roles = toMap(usersByRole);
    const examStatus = toMap(examsByStatus);
    const subStatus = toMap(subsByStatus);

    res.status(200).json({
      success: true,
      generatedAt: now.toISOString(),
      users: {
        total: Object.values(roles).reduce((a, b) => a + b, 0),
        students: roles.student || 0,
        teachers: roles.teacher || 0,
        admins: roles.admin || 0,
        inactive: inactiveUsers,
        newLast7Days: newUsers7d,
      },
      exams: {
        total: examsTotal,
        byStatus: examStatus,
        // "Active" = status 'ongoing' (the only live state in the Exam model).
        active: examStatus.ongoing || 0,
      },
      submissions: {
        total: subsTotal,
        byStatus: subStatus,
        // "Ongoing attempt" = submission with status 'in-progress'.
        ongoing: subStatus['in-progress'] || 0,
        flaggedForReview: flaggedSubs,
        perDay: submissionsPerDay,
      },
      violations: {
        total: violationsTotal,
        last24Hours: violations24h,
        byType: toMap(violationsByType),
        bySeverity: toMap(violationsBySeverity),
      },
    });
  } catch (error) {
    fail(res, error, 'overview');
  }
};

// @route  GET /api/admin/activity?type=all|exams|submissions|violations&page=&limit=
// @access Admin
exports.getActivity = async (req, res) => {
  try {
    const type = ['all', 'exams', 'submissions', 'violations'].includes(req.query.type) ? req.query.type : 'all';

    const queries = {
      exams: (skip, limit) =>
        Exam.find().sort({ createdAt: -1 }).skip(skip).limit(limit)
          .select('title subject status startTime endTime createdAt createdBy')
          .populate('createdBy', 'name').lean(),
      submissions: (skip, limit) =>
        Submission.find().sort({ updatedAt: -1 }).skip(skip).limit(limit)
          .select('exam student status score violationCount cheatingPercentage flaggedForReview startTime submitTime updatedAt')
          .populate('exam', 'title').populate('student', 'name studentId').lean(),
      violations: (skip, limit) =>
        ViolationLog.find().sort({ timestamp: -1 }).skip(skip).limit(limit)
          .select('exam student violationType severity timestamp')
          .populate('exam', 'title').populate('student', 'name studentId').lean(),
    };
    const counts = { exams: Exam, submissions: Submission, violations: ViolationLog };

    if (type === 'all') {
      const limit = Math.min(20, Math.max(1, parseInt(req.query.limit, 10) || 8));
      const [exams, submissions, violations] = await Promise.all([
        queries.exams(0, limit), queries.submissions(0, limit), queries.violations(0, limit),
      ]);
      return res.status(200).json({ success: true, exams, submissions, violations });
    }

    const { page, limit, skip } = parsePaging(req.query);
    const [items, total] = await Promise.all([queries[type](skip, limit), counts[type].countDocuments()]);
    res.status(200).json({
      success: true, type, items,
      pagination: { page, limit, total, pages: Math.ceil(total / limit) || 1 },
    });
  } catch (error) {
    fail(res, error, 'activity');
  }
};

// @route  GET /api/admin/logs?level=error&limit=50
// @access Admin
exports.getLogs = (req, res) => {
  const limit = Math.min(errorLog.MAX_ENTRIES, Math.max(1, parseInt(req.query.limit, 10) || 50));
  const level = ['error', 'warn'].includes(req.query.level) ? req.query.level : undefined;
  res.status(200).json({
    success: true,
    source: 'in-memory buffer of sanitized 5xx/unhandled errors; clears on server restart',
    capacity: errorLog.MAX_ENTRIES,
    logs: errorLog.getRecent({ level, limit }),
  });
};

// @route  GET /api/admin/users?q=&role=&status=&page=&limit=
// @access Admin
exports.listUsers = async (req, res) => {
  try {
    const { page, limit, skip } = parsePaging(req.query, 10, 50);
    const filter = {};
    if (['student', 'teacher', 'admin'].includes(req.query.role)) filter.role = req.query.role;
    if (req.query.status === 'active') filter.isActive = { $ne: false };
    if (req.query.status === 'inactive') filter.isActive = false;
    const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 60) : '';
    if (q) {
      const rx = new RegExp(escapeRegex(q), 'i');
      filter.$or = [{ name: rx }, { email: rx }, { studentId: rx }];
    }

    const [users, total] = await Promise.all([
      User.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit)
        .select('name email role studentId department isActive createdAt').lean(),
      User.countDocuments(filter),
    ]);
    res.status(200).json({
      success: true, users,
      pagination: { page, limit, total, pages: Math.ceil(total / limit) || 1 },
    });
  } catch (error) {
    fail(res, error, 'users');
  }
};

// @route  PATCH /api/admin/users/:id/status   body: { isActive: boolean }
// @access Admin - audited
exports.setUserStatus = async (req, res) => {
  try {
    const { id } = req.params;
    const { isActive } = req.body;
    if (!mongoose.isValidObjectId(id)) return res.status(400).json({ success: false, message: 'Invalid user id' });
    if (typeof isActive !== 'boolean') return res.status(400).json({ success: false, message: 'isActive must be true or false' });
    if (id === req.user._id.toString()) return res.status(400).json({ success: false, message: 'You cannot change your own status' });

    const target = await User.findById(id);
    if (!target) return res.status(404).json({ success: false, message: 'User not found' });
    if (target.role === 'admin') return res.status(403).json({ success: false, message: 'Admin accounts cannot be deactivated here' });

    target.isActive = isActive;
    await target.save({ validateBeforeSave: false });

    await AuditLog.create({
      actor: req.user._id,
      action: isActive ? 'user.activate' : 'user.deactivate',
      target: target._id,
      details: `${target.role} account`,
    });

    res.status(200).json({ success: true, user: { _id: target._id, isActive: target.isActive } });
  } catch (error) {
    fail(res, error, 'user status update');
  }
};
