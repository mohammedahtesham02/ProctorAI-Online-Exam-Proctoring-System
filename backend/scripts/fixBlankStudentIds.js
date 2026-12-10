/**
 * Removes empty-string / null studentId values left over from old registrations
 * (they break the unique sparse index). Dry run by default.
 *
 *   npm run fix-student-ids            # report only
 *   npm run fix-student-ids -- --apply # actually unset the field
 * Back up the database first.
 */
require('dotenv').config();
const mongoose = require('mongoose');
const User = require('../models/User');

const apply = process.argv.includes('--apply');

(async () => {
  try {
    await mongoose.connect(process.env.MONGO_URI || 'mongodb://localhost:27017/exam_proctoring');
    const filter = { $or: [{ studentId: '' }, { studentId: null }, { studentId: /^\s+$/ }] };
    const count = await User.collection.countDocuments(filter);
    console.log(`[fix-student-ids] ${count} user(s) with a blank studentId.`);
    if (apply && count) {
      const r = await User.collection.updateMany(filter, { $unset: { studentId: '' } });
      console.log(`[fix-student-ids] Updated ${r.modifiedCount} user(s).`);
    } else if (count) {
      console.log('[fix-student-ids] Dry run. Re-run with --apply to fix.');
    }
  } catch (err) {
    console.error('[fix-student-ids] Failed:', err.message);
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
})();
