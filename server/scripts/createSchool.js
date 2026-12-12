const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });

const mongoose = require('mongoose');
const { connectDB } = require('../src/config/db');
const School = require('../src/models/School');

async function createSchool() {
  const rawName = process.argv[2];
  const rawCode = process.argv[3];

  const name = typeof rawName === 'string' ? rawName.trim() : '';
  const schoolCode = typeof rawCode === 'string' ? rawCode.trim().toUpperCase() : '';

  if (!name || !schoolCode) {
    console.error('Usage: node server/scripts/createSchool.js "<School Name>" "<SCHOOL_CODE>"');
    process.exitCode = 1;
    return;
  }

  const connected = await connectDB();
  if (!connected) {
    console.error('Unable to connect to MongoDB. Check MONGODB_URI in server/.env.');
    process.exitCode = 1;
    return;
  }

  try {
    const existing = await School.findOne({ schoolCode });
    if (existing) {
      console.log(`School already exists: id=${existing._id.toString()}, schoolCode=${existing.schoolCode}`);
      return;
    }

    const school = await School.create({ name, schoolCode });
    console.log(`School created successfully: id=${school._id.toString()}, schoolCode=${school.schoolCode}`);
  } catch (error) {
    console.error('Failed to create school:', error.message);
    process.exitCode = 1;
  } finally {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.connection.close();
    }
  }
}

createSchool();
