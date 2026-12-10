const jwt = require('jsonwebtoken');
const User = require('../models/User');

const generateToken = (id) => {
  return jwt.sign({ id }, process.env.JWT_SECRET, {
    expiresIn: process.env.JWT_EXPIRE || '7d',
  });
};

// Roles that may be chosen through PUBLIC registration. 'admin' is never
// allowed here - the first Admin is provisioned with `npm run create-admin`.
const PUBLIC_ROLES = ['student', 'teacher'];

// @route  POST /api/auth/register
// @access Public
exports.register = async (req, res) => {
  try {
    const { name, password, role, department } = req.body;
    const email = typeof req.body.email === 'string' ? req.body.email.trim().toLowerCase() : '';

    if (!name || !email || !password) {
      return res.status(400).json({ success: false, message: 'Name, email and password are required' });
    }

    // Enforce role on the server - hiding the option in the UI is not a control.
    const requestedRole = role === undefined || role === '' ? 'student' : role;
    if (requestedRole === 'admin') {
      return res.status(403).json({ success: false, message: 'Admin accounts cannot be created through registration' });
    }
    if (typeof requestedRole !== 'string' || !PUBLIC_ROLES.includes(requestedRole)) {
      return res.status(400).json({ success: false, message: 'Invalid role' });
    }

    const existingUser = await User.findOne({ email });
    if (existingUser) {
      return res.status(400).json({ success: false, message: 'Email already registered' });
    }

    // studentId only applies to students; blank values are omitted entirely.
    const studentId =
      requestedRole === 'student' && typeof req.body.studentId === 'string' && req.body.studentId.trim()
        ? req.body.studentId.trim()
        : undefined;

    const user = await User.create({
      name,
      email,
      password,
      role: requestedRole,
      studentId,
      department,
    });
    const token = generateToken(user._id);

    res.status(201).json({
      success: true,
      token,
      user: { id: user._id, name: user.name, email: user.email, role: user.role },
    });
  } catch (error) {
    if (error.code === 11000) {
      const field = Object.keys(error.keyPattern || {})[0];
      const message = field === 'studentId' ? 'Student ID already registered' : 'Email already registered';
      return res.status(400).json({ success: false, message });
    }
    if (error.name === 'ValidationError') {
      return res.status(400).json({ success: false, message: error.message });
    }
    console.error('Register error:', error.message);
    res.status(500).json({ success: false, message: 'Registration failed' });
  }
};

// @route  POST /api/auth/login
// @access Public
exports.login = async (req, res) => {
  try {
    const password = req.body.password;
    const email = typeof req.body.email === 'string' ? req.body.email.trim().toLowerCase() : '';

    if (!email || !password) {
      return res.status(400).json({ success: false, message: 'Email and password required' });
    }

    // password field has select:false in schema, so explicitly include it
    const user = await User.findOne({ email }).select('+password');
    if (!user) {
      return res.status(401).json({ success: false, message: 'Invalid credentials' });
    }

    const isMatch = await user.comparePassword(password);
    if (!isMatch) {
      return res.status(401).json({ success: false, message: 'Invalid credentials' });
    }

    if (user.isActive === false) {
      return res.status(403).json({ success: false, message: 'Your account has been deactivated. Contact an administrator.' });
    }

    const token = generateToken(user._id);

    res.status(200).json({
      success: true,
      token,
      user: { id: user._id, name: user.name, email: user.email, role: user.role },
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// @route  GET /api/auth/me
// @access Private
exports.getMe = async (req, res) => {
  try {
    res.status(200).json({ success: true, user: req.user });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};
