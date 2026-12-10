/**
 * One-time, idempotent Admin provisioning.
 *
 *   ADMIN_NAME="Site Admin" ADMIN_EMAIL=admin@example.com ADMIN_PASSWORD='...' \
 *     npm run create-admin
 *
 * - If an Admin already exists, nothing is changed (password is never reset).
 * - Uses the User model so the bcrypt pre-save hook hashes the password.
 * - Never prints the password or any token.
 */
require('dotenv').config();
const mongoose = require('mongoose');
const User = require('../models/User');

const fail = (msg) => {
  console.error(`[create-admin] ${msg}`);
  return 1;
};

const validatePassword = (pw) => {
  if (pw.length < 12) return 'ADMIN_PASSWORD must be at least 12 characters';
  if (!/[a-z]/.test(pw) || !/[A-Z]/.test(pw) || !/\d/.test(pw) || !/[^A-Za-z0-9]/.test(pw)) {
    return 'ADMIN_PASSWORD must include upper-case, lower-case, a digit and a symbol';
  }
  return null;
};

async function main() {
  const name = (process.env.ADMIN_NAME || '').trim();
  const email = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD || '';

  if (!name || !email || !password) {
    return fail('ADMIN_NAME, ADMIN_EMAIL and ADMIN_PASSWORD must all be set');
  }
  if (!/^\S+@\S+\.\S+$/.test(email)) return fail('ADMIN_EMAIL is not a valid email');
  const pwError = validatePassword(password);
  if (pwError) return fail(pwError);

 const mongoUri = process.env.MONGO_URI;

if (!mongoUri) {
  return fail('MONGO_URI is missing. Admin creation stopped.');
}

await mongoose.connect(mongoUri);

  const existingAdmin = await User.findOne({ role: 'admin' }).select('_id');
  if (existingAdmin) {
    console.log('[create-admin] An Admin already exists. No changes made.');
    return 0;
  }

  const emailTaken = await User.findOne({ email }).select('_id role');
  if (emailTaken) {
    return fail(`That email is already used by a ${emailTaken.role} account. Choose a different ADMIN_EMAIL.`);
  }

  await User.create({ name, email, password, role: 'admin' });
  console.log(`[create-admin] Admin account created for ${email}.`);
  console.log('[create-admin] Remove ADMIN_PASSWORD from the environment now.');
  return 0;
}

main()
  .then((code) => process.exitCode = code)
  .catch((err) => {
    console.error('[create-admin] Unexpected failure:', err.message);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
