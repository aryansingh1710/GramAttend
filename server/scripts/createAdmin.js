const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });

const mongoose = require('mongoose');
const { connectDB } = require('../src/config/db');
const School = require('../src/models/School');
const User = require('../src/models/User');
const { hashPassword } = require('../src/utils/password');
const { ROLES } = require('../src/constants/roles');

const TARGET_SCHOOL_CODE = 'GRAMDEMO001';

function normalizeEmail(value) {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim().toLowerCase();
  return trimmed || undefined;
}

function normalizePhone(value) {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim().replace(/[\s\-()]/g, '');
  return trimmed || undefined;
}

async function createAdmin() {
  const name = typeof process.argv[2] === 'string' ? process.argv[2].trim() : '';
  const email = normalizeEmail(process.argv[3]);
  const phone = normalizePhone(process.argv[4]);
  const password = process.env.ADMIN_SEED_PASSWORD;

  if (!name || (!email && !phone)) {
    console.error(
      'Usage: node server/scripts/createAdmin.js "<Name>" "<Email or \'\'>" "<Phone or \'\'>"'
    );
    process.exitCode = 1;
    return;
  }

  if (typeof password !== 'string' || password.trim().length === 0) {
    console.error('ADMIN_SEED_PASSWORD is required in server/.env.');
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

    const school = await School.findOne({ schoolCode: TARGET_SCHOOL_CODE });
    if (!school) {
      console.error(`School with schoolCode "${TARGET_SCHOOL_CODE}" not found. Create it first.`);
      process.exitCode = 1;
      return;
    }

    const hashedPassword = await hashPassword(password);

    const admin = await User.create({
      name,
      email,
      phone,
      password: hashedPassword,
      role: ROLES.SCHOOL_ADMIN,
      schoolId: school._id,
      assignedClasses: [],
      isActive: true,
    });

    console.log(
      `Admin created successfully: id=${admin._id.toString()}, role=${admin.role}, schoolId=${school._id.toString()}`
    );
  } catch (error) {
    if (error.code === 11000) {
      console.error('An account with this email or phone already exists.');
    } else {
      console.error('Failed to create admin:', error.message);
    }
    process.exitCode = 1;
  } finally {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.connection.close();
    }
  }
}

createAdmin();
