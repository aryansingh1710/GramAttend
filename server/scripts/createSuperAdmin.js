const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });

const mongoose = require('mongoose');
const { connectDB } = require('../src/config/db');
const User = require('../src/models/User');
const { hashPassword } = require('../src/utils/password');
const { ROLES } = require('../src/constants/roles');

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

function isStrongPassword(password) {
  return (
    typeof password === 'string' &&
    password.length >= 12 &&
    password.length <= 72 &&
    /^[\x20-\x7e]+$/.test(password) &&
    /[a-z]/.test(password) &&
    /[A-Z]/.test(password) &&
    /\d/.test(password) &&
    /[^A-Za-z0-9]/.test(password)
  );
}

async function createSuperAdmin() {
  const name = typeof process.env.SUPER_ADMIN_NAME === 'string'
    ? process.env.SUPER_ADMIN_NAME.trim()
    : '';
  const email = normalizeEmail(process.env.SUPER_ADMIN_EMAIL);
  const phone = normalizePhone(process.env.SUPER_ADMIN_PHONE);
  const password = process.env.SUPER_ADMIN_SEED_PASSWORD;

  if (!name || (!email && !phone)) {
    console.error('Set SUPER_ADMIN_NAME and at least one of SUPER_ADMIN_EMAIL or SUPER_ADMIN_PHONE in server/.env.');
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
  if (!isStrongPassword(password)) {
    console.error('SUPER_ADMIN_SEED_PASSWORD must be 12-72 printable ASCII characters with uppercase, lowercase, a number, and a symbol.');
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
    if (matches.length > 0) {
      if (matches.length === 1 && matches[0].role === ROLES.SUPER_ADMIN) {
        console.log('A Super Admin account already exists for this identifier.');
        return;
      }
      if (matches.length === 1 && [ROLES.ADMIN, ROLES.SCHOOL_ADMIN].includes(matches[0].role)) {
        console.error('A school administrator account already exists for this identifier. Use npm run promote:super-admin instead.');
        process.exitCode = 1;
        return;
      }
      console.error('The configured identifier is already used by an account. Choose the correct account before creating a Super Admin.');
      process.exitCode = 1;
      return;
    }

    const hashedPassword = await hashPassword(password);
    await User.create({
      name,
      ...(email ? { email } : {}),
      ...(phone ? { phone } : {}),
      password: hashedPassword,
      role: ROLES.SUPER_ADMIN,
      assignedClasses: [],
      isActive: true,
      tokenVersion: 0,
    });

    console.log('Super Admin account created. Remove SUPER_ADMIN_SEED_PASSWORD from server/.env and sign in.');
  } catch (error) {
    if (error.code === 11000) {
      console.error('An account with this email or phone already exists.');
    } else if (error.name === 'ValidationError') {
      console.error('Invalid Super Admin account data:', error.message);
    } else {
      console.error('Failed to create Super Admin account:', error.message);
    }
    process.exitCode = 1;
  } finally {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.connection.close();
    }
  }
}

createSuperAdmin();
