const bcrypt = require('bcrypt');

const SALT_ROUNDS = 12;

async function hashPassword(plainPassword) {
  if (typeof plainPassword !== 'string' || plainPassword.trim().length === 0) {
    throw new Error('Password must be a non-empty string.');
  }
  return bcrypt.hash(plainPassword, SALT_ROUNDS);
}

async function comparePassword(plainPassword, hashedPassword) {
  if (
    typeof plainPassword !== 'string' ||
    plainPassword.length === 0 ||
    typeof hashedPassword !== 'string' ||
    hashedPassword.length === 0
  ) {
    return false;
  }

  try {
    return await bcrypt.compare(plainPassword, hashedPassword);
  } catch {
    return false;
  }
}

module.exports = {
  hashPassword,
  comparePassword,
};
