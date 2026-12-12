const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });

const mongoose = require('mongoose');
const { connectDB } = require('../src/config/db');
const User = require('../src/models/User');

function normalizeEmail(value) {
  if (typeof value !== 'string') return '';
  return value.trim().toLowerCase();
}

function normalizePhone(value) {
  if (typeof value !== 'string') return '';
  return value.trim().replace(/[\s\-()]/g, '');
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

async function promoteSuperAdmin() {
  const email = normalizeEmail(process.env.SUPER_ADMIN_EMAIL);
  const phone = normalizePhone(process.env.SUPER_ADMIN_PHONE);

  if (!email && !phone) {
    console.error('Set SUPER_ADMIN_EMAIL or SUPER_ADMIN_PHONE in server/.env to the existing account identifier.');
    process.exitCode = 1;
    return;
  }
  if (email && !/^\S+@\S+\.\S+$/.test(email)) {
    console.error('SUPER_ADMIN_EMAIL must be a valid email address.');
    process.exitCode = 1;
    return;
  }
  if (phone && !/^\+?[1-9]\d{9,14}$/.test(phone)) {
    console.error('SUPER_ADMIN_PHONE must be a valid phone number with 10 to 15 digits.');
    process.exitCode = 1;
    return;
  }

  try {
    const connected = await connectDB();
    if (!connected) {
      console.error('Unable to connect to MongoDB. Check MONGODB_URI in server/.env.');
      process.exitCode = 1;
      return;
    }

    const accountLookup = [];
    if (email) accountLookup.push({ email: new RegExp(`^${escapeRegex(email)}$`, 'i') });
    if (phone) accountLookup.push({ phone });
    const matches = await User.find({ $or: accountLookup }).limit(2);
    if (matches.length === 0) {
      console.error('No account matched this identifier in this database. Check MONGODB_URI, or use npm run create:super-admin if no account exists yet.');
      process.exitCode = 1;
      return;
    }
    if (matches.length > 1) {
      console.error('The configured identifiers matched more than one account. Set only the correct email or phone.');
      process.exitCode = 1;
      return;
    }
    const user = matches[0];
    if (!user.isActive) {
      console.error('The account is inactive. Activate it before promotion.');
      process.exitCode = 1;
      return;
    }
    if (user.role !== 'ADMIN' && user.role !== 'SUPER_ADMIN') {
      console.error('Only an existing ADMIN account can be promoted.');
      process.exitCode = 1;
      return;
    }
    if (user.role === 'SUPER_ADMIN' && !user.schoolId) {
      console.log('This account is already a platform Super Admin.');
      return;
    }

    const currentVersion = user.tokenVersion === undefined ? 0 : user.tokenVersion;
    if (!Number.isSafeInteger(currentVersion) || currentVersion < 0 || currentVersion === Number.MAX_SAFE_INTEGER) {
      console.error('The account token version is invalid; no changes were made.');
      process.exitCode = 1;
      return;
    }

    user.role = 'SUPER_ADMIN';
    user.schoolId = undefined;
    user.assignedClasses = [];
    user.tokenVersion = currentVersion + 1;
    await user.save();

    console.log('Account promoted to SUPER_ADMIN. Sign in again to continue.');
  } catch (error) {
    console.error('Failed to promote account:', error.message);
    process.exitCode = 1;
  } finally {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.connection.close();
    }
  }
}

promoteSuperAdmin();
