const crypto = require('node:crypto');

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const SCHOOL_CODE_RETRIES = 5;
const ACTIVATION_TTL_MS = 24 * 60 * 60 * 1000;
const APPLICANT_VERIFICATION_TTL_MS = 60 * 60 * 1000;
const APPLICANT_SESSION_TTL_MS = 15 * 60 * 1000;

function randomCode(prefix) {
  let suffix = '';
  for (let index = 0; index < 6; index += 1) suffix += CODE_ALPHABET[crypto.randomInt(CODE_ALPHABET.length)];
  return `${prefix}-${suffix}`;
}

function generateSchoolCode() { return randomCode('GRAM'); }
function generateApplicationReference() { return randomCode('APP'); }
function generateActivationToken() { return crypto.randomBytes(32).toString('base64url'); }
function generateApplicantVerificationToken() { return crypto.randomBytes(32).toString('base64url'); }
function generateApplicantSessionToken() { return crypto.randomBytes(32).toString('base64url'); }
function hashActivationToken(token) { return crypto.createHash('sha256').update(token).digest('hex'); }
function hashApplicantToken(token) { return crypto.createHash('sha256').update(token).digest('hex'); }
function hashSchoolContact(value) { return crypto.createHash('sha256').update(normalizeEmail(value)).digest('hex'); }

function encryptionKey(configuredValue = process.env.ACTIVATION_TOKEN_ENCRYPTION_KEY) {
  const value = configuredValue;
  if (typeof value !== 'string' || !/^[a-f\d]{64}$/i.test(value)) throw new Error('ACTIVATION_TOKEN_ENCRYPTION_KEY is not configured.');
  return Buffer.from(value, 'hex');
}

function tokenEnvelopeAad(record) {
  if (record?.purpose !== 'APPLICANT_VERIFICATION' || !record?.applicationId || !record?.userId || !record?.generation || !record?.to) return null;
  return Buffer.from(JSON.stringify([
    record.purpose || 'ADMIN_ACTIVATION', String(record.applicationId), String(record.userId),
    Number(record.generation), normalizeEmail(record.to),
  ]));
}

function encryptActivationToken(token, keyValue, context) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', encryptionKey(keyValue), iv);
  const aad = tokenEnvelopeAad(context);
  if (aad) cipher.setAAD(aad);
  const ciphertext = Buffer.concat([cipher.update(token, 'utf8'), cipher.final()]);
  return { tokenCiphertext: ciphertext.toString('base64url'), tokenIv: iv.toString('base64url'), tokenTag: cipher.getAuthTag().toString('base64url') };
}

function decryptActivationToken(record, keyValue) {
  const decipher = crypto.createDecipheriv('aes-256-gcm', encryptionKey(keyValue), Buffer.from(record.tokenIv, 'base64url'));
  const aad = tokenEnvelopeAad(record);
  if (aad) decipher.setAAD(aad);
  decipher.setAuthTag(Buffer.from(record.tokenTag, 'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(record.tokenCiphertext, 'base64url')), decipher.final()]).toString('utf8');
}

function normalizeEmail(value) { return typeof value === 'string' ? value.trim().toLowerCase() : ''; }
function normalizePhone(value) { return typeof value === 'string' ? value.trim().replace(/[\s\-()]/g, '') : ''; }

function validateRegistration(body) {
  const allowed = ['schoolName', 'address', 'schoolContactEmail', 'schoolContactPhone', 'adminName', 'adminEmail', 'adminPhone'];
  if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).some((key) => !allowed.includes(key))) return null;
  const value = {
    schoolName: typeof body.schoolName === 'string' ? body.schoolName.trim() : '',
    address: typeof body.address === 'string' ? body.address.trim() : '',
    schoolContactEmail: normalizeEmail(body.schoolContactEmail),
    schoolContactPhone: normalizePhone(body.schoolContactPhone),
    adminName: typeof body.adminName === 'string' ? body.adminName.trim() : '',
    adminEmail: normalizeEmail(body.adminEmail),
    adminPhone: normalizePhone(body.adminPhone),
  };
  if (!value.schoolName || value.schoolName.length > 160 || !value.address || value.address.length > 500 ||
    !/^\S+@\S+\.\S+$/.test(value.schoolContactEmail) || !/^\+?[1-9]\d{9,14}$/.test(value.schoolContactPhone) ||
    !value.adminName || value.adminName.length > 120 || !/^\S+@\S+\.\S+$/.test(value.adminEmail) ||
    !/^\+?[1-9]\d{9,14}$/.test(value.adminPhone)) return null;
  return value;
}

function validateApplicantCorrection(body) {
  const allowed = ['schoolName', 'address', 'schoolContactEmail', 'schoolContactPhone', 'adminName', 'adminPhone'];
  if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).some((key) => !allowed.includes(key))) return null;
  const value = validateRegistration({ ...body, adminEmail: 'applicant@example.org' });
  if (!value) return null;
  const { adminEmail, ...correction } = value;
  return correction;
}

function registrationSnapshot(value, submittedAt = new Date()) {
  return {
    submittedAt,
    school: { name: value.schoolName, address: value.address, contactEmail: value.schoolContactEmail, contactPhone: value.schoolContactPhone },
    initialAdmin: { name: value.adminName, email: value.adminEmail, phone: value.adminPhone },
  };
}

module.exports = {
  ACTIVATION_TTL_MS, APPLICANT_SESSION_TTL_MS, APPLICANT_VERIFICATION_TTL_MS, SCHOOL_CODE_RETRIES, decryptActivationToken, encryptActivationToken,
  generateActivationToken, generateApplicationReference, generateSchoolCode,
  generateApplicantSessionToken, generateApplicantVerificationToken, hashApplicantToken,
  hashActivationToken, hashSchoolContact, normalizeEmail, normalizePhone, registrationSnapshot,
  tokenEnvelopeAad, validateApplicantCorrection, validateRegistration,
};
