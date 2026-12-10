const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Name is required'],
      trim: true,
    },
    email: {
      type: String,
      required: [true, 'Email is required'],
      unique: true,
      lowercase: true,
      trim: true,
      match: [/^\S+@\S+\.\S+$/, 'Please enter a valid email'],
    },
    password: {
      type: String,
      required: [true, 'Password is required'],
      minlength: 6,
      select: false, // don't return password by default in queries
    },
    role: {
      type: String,
      enum: ['admin', 'teacher', 'student'],
      default: 'student',
      required: true,
    },
    // Only relevant for students
    studentId: {
      type: String,
      trim: true,
      unique: true,
      sparse: true, // allows null for non-students, still unique when present
    },
    department: {
      type: String,
      trim: true,
    },
    profilePhoto: {
      type: String, // URL / path to stored image
      default: '',
    },
    isActive: {
      type: Boolean,
      default: true,
    },
  },
  { timestamps: true } // adds createdAt, updatedAt
);

// Never store a blank/empty studentId (an empty string is a real value to a
// unique index and causes E11000 duplicate-key errors). Only students keep one.
userSchema.pre('validate', function (next) {
  const id = typeof this.studentId === 'string' ? this.studentId.trim() : this.studentId;
  if (this.role !== 'student' || !id) {
    this.studentId = undefined;
  } else {
    this.studentId = id;
  }
  next();
});

// Hash password before saving
userSchema.pre('save', async function (next) {
  if (!this.isModified('password')) return next();
  const salt = await bcrypt.genSalt(10);
  this.password = await bcrypt.hash(this.password, salt);
  next();
});

// Instance method to compare passwords on login
userSchema.methods.comparePassword = async function (enteredPassword) {
  return await bcrypt.compare(enteredPassword, this.password);
};

module.exports = mongoose.model('User', userSchema);
