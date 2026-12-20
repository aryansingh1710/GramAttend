const crypto = require('node:crypto');
const mongoose = require('mongoose');
const School = require('../models/School');
const SchoolApplication = require('../models/SchoolApplication');
const EmailOutbox = require('../models/EmailOutbox');
const ApplicantAuthorization = require('../models/ApplicantAuthorization');
const User = require('../models/User');
const { comparePassword, hashPassword } = require('../utils/password');
const {
  ACTIVATION_TTL_MS, APPLICANT_SESSION_TTL_MS, APPLICANT_VERIFICATION_TTL_MS, SCHOOL_CODE_RETRIES,
  encryptActivationToken, generateActivationToken, generateApplicantSessionToken,
  generateApplicantVerificationToken, generateApplicationReference, generateSchoolCode,
  hashActivationToken, hashApplicantToken, hashSchoolContact, normalizeEmail, normalizePhone,
  registrationSnapshot, validateApplicantCorrection, validateRegistration,
} = require('../utils/schoolApplication');
const { isStrongPassword } = require('./authController');
const { drainActivationOutbox } = require('../services/activationOutbox');

const genericStatusResponse = { status: 'success', message: 'If the application details match, the current status is shown below.' };
const safeFailure = (next, message = 'Unable to process the school application.') => {
  const error = new Error(message); error.statusCode = 500; return next(error);
};

async function transaction(work) {
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => { result = await work(session); });
    return result;
  } finally { await session.endSession(); }
}

function duplicateKey(error, key) {
  return error?.code === 11000 && Boolean(error.keyPattern) && Object.prototype.hasOwnProperty.call(error.keyPattern, key);
}

function isPendingInitialAdmin(user) {
  // New registrations are inactive until activation. Keep accepting pending
  // applications created before that lifecycle change (active but unactivated).
  return Boolean(user && typeof user.isActive === 'boolean' && user.isActivated === false);
}

const pendingInitialAdminFilter = {
  isActive: { $in: [false, true] },
  isActivated: false,
};

const genericRegistrationResponse = {
  status: 'success',
  message: 'If these details are eligible, check the initial administrator email for next steps.',
};

function respondToRegistration(res) {
  return res.status(202).json(genericRegistrationResponse);
}

function registrationPayload(value) {
  return {
    name: value.schoolName, address: value.address, contactEmail: value.schoolContactEmail,
    contactPhone: value.schoolContactPhone,
  };
}

async function registerSchoolApplication(req, res, next, { encryptToken = encryptActivationToken } = {}) {
  const value = validateRegistration(req.body);
  if (!value) return res.status(400).json({ status: 'error', message: 'Provide valid school and initial administrator details.' });
  try {
    for (let attempt = 0; attempt < SCHOOL_CODE_RETRIES; attempt += 1) {
      const referenceId = generateApplicationReference();
      const dummyPassword = await hashPassword(crypto.randomBytes(32).toString('base64url'));
      try {
        await transaction(async (session) => {
          const schoolCode = generateSchoolCode();
          const [school] = await School.create([{ ...registrationPayload(value), schoolCode, approvalStatus: 'PENDING' }], { session });
          const [admin] = await User.create([{
            name: value.adminName, email: value.adminEmail, phone: value.adminPhone, password: dummyPassword,
            role: 'SCHOOL_ADMIN', schoolId: school._id, assignedClasses: [], isActive: false,
            isActivated: false, mustChangePassword: false, tokenVersion: 0,
          }], { session });
          const submittedAt = new Date();
          const [application] = await SchoolApplication.create([{
            referenceId, schoolId: school._id, initialAdminId: admin._id, submittedAt,
            schoolContactKey: hashSchoolContact(value.schoolContactEmail),
            submissionHistory: [registrationSnapshot(value, submittedAt)],
          }], { session });
          const verificationToken = generateApplicantVerificationToken();
          const verificationGeneration = 1;
          const verificationOutboxContext = { purpose: 'APPLICANT_VERIFICATION', applicationId: application._id, userId: admin._id, generation: verificationGeneration, to: admin.email };
          await ApplicantAuthorization.create([{
            applicationId: application._id, initialAdminId: admin._id,
            verificationTokenHash: hashApplicantToken(verificationToken),
            verificationExpiresAt: new Date(Date.now() + APPLICANT_VERIFICATION_TTL_MS),
            verificationGeneration,
          }], { session });
          await EmailOutbox.create([{
            idempotencyKey: `${application._id}:applicant-verification:${verificationGeneration}`,
            applicationId: application._id, userId: admin._id, purpose: 'APPLICANT_VERIFICATION',
            to: admin.email, generation: verificationGeneration,
            ...encryptToken(verificationToken, undefined, verificationOutboxContext), status: 'PENDING', attempts: 0,
          }], { session });
        });
        setImmediate(() => { void drainActivationOutbox(); });
        return respondToRegistration(res);
      } catch (error) {
        if (duplicateKey(error, 'schoolCode')) continue;
        if (duplicateKey(error, 'referenceId')) continue;
        if (error?.code === 11000) return respondToRegistration(res);
        throw error;
      }
    }
    return respondToRegistration(res);
  } catch (error) {
    return safeFailure(next);
  }
}

async function getApplicationStatus(req, res, next) {
  if (!req.applicant?.applicationId || !req.applicant?.initialAdminId) return res.status(401).json({ status: 'error', message: 'Applicant verification is required.' });
  try {
    const applicationRecord = await SchoolApplication.findById(req.applicant.applicationId).lean();
    if (!applicationRecord || String(applicationRecord.initialAdminId) !== String(req.applicant.initialAdminId)) return res.status(401).json({ status: 'error', message: 'Applicant session is invalid or expired.' });
    const admin = await User.findById(applicationRecord.initialAdminId).select('name email phone isActive isActivated activationGeneration').lean();
    const school = await School.findById(applicationRecord.schoolId).select('name address contactEmail contactPhone approvalStatus rejectionReason').lean();
    if (!school || !admin) return res.status(401).json({ status: 'error', message: 'Applicant session is invalid or expired.' });
    return res.status(200).json({ ...genericStatusResponse, application: {
      referenceId: applicationRecord.referenceId,
      status: school.approvalStatus || 'APPROVED',
      ...(school.approvalStatus === 'REJECTED' ? { rejectionReason: school.rejectionReason || '' } : {}),
      ...(school.approvalStatus === 'REJECTED' ? { editableApplication: {
        schoolName: school.name, address: school.address, schoolContactEmail: school.contactEmail,
        schoolContactPhone: school.contactPhone, adminName: admin.name,
        adminPhone: admin.phone,
      } } : {}),
      ...(school.approvalStatus === 'APPROVED' && !admin.isActivated ? { activationDeliveryStatus: applicationRecord.activationDeliveryStatus, activation: applicationRecord.activationDeliveryStatus === 'SENT' ? 'The activation email was accepted by the email provider.' : 'Activation email delivery is not confirmed yet.' } : {}),
      ...(school.approvalStatus === 'APPROVED' && admin.isActivated ? { activation: 'Account activated. You may sign in.' } : {}),
    } });
  } catch { return safeFailure(next); }
}

async function revokeApplicantSession(req, res, next) {
  if (!req.applicant?.authorizationId) return res.status(401).json({ status: 'error', message: 'Applicant verification is required.' });
  try {
    await ApplicantAuthorization.updateOne({ _id: req.applicant.authorizationId, sessionRevokedAt: { $exists: false } }, {
      $set: { sessionRevokedAt: new Date() }, $unset: { sessionTokenHash: 1, sessionExpiresAt: 1 },
    });
    return res.status(200).json({ status: 'success', message: 'Applicant session ended.' });
  } catch { return safeFailure(next); }
}

async function resubmitApplication(req, res, next) {
  if (!req.applicant?.applicationId || !req.applicant?.initialAdminId) return res.status(401).json({ status: 'error', message: 'Applicant verification is required.' });
  const value = validateApplicantCorrection(req.body);
  if (!value) return res.status(400).json({ status: 'error', message: 'Provide valid corrected application details.' });
  try {
    await transaction(async (session) => {
      const application = await SchoolApplication.findOne({ _id: req.applicant.applicationId, initialAdminId: req.applicant.initialAdminId }).session(session).lean();
      const admin = application ? await User.findOne({ _id: application.initialAdminId, ...pendingInitialAdminFilter }).select('email phone name isActive isActivated').session(session).lean() : null;
      if (!application || !admin) throw Object.assign(new Error('APPLICATION_NOT_ELIGIBLE'), { code: 'APPLICATION_NOT_ELIGIBLE' });
      const school = await School.findOneAndUpdate(
        { _id: application.schoolId, approvalStatus: 'REJECTED' },
        { $set: { ...registrationPayload(value), approvalStatus: 'PENDING' }, $unset: { rejectedAt: 1, rejectedBy: 1, rejectionReason: 1 } },
        { new: true, runValidators: true, session }
      );
      if (!school) throw Object.assign(new Error('APPLICATION_CONFLICT'), { code: 'APPLICATION_CONFLICT' });
      const submittedAt = new Date();
      const updated = await SchoolApplication.updateOne(
        { _id: application._id, schoolId: school._id, initialAdminId: admin._id },
        { $set: { submittedAt, schoolContactKey: hashSchoolContact(value.schoolContactEmail), activationDeliveryStatus: 'NOT_SENT' }, $push: { submissionHistory: registrationSnapshot({ ...value, adminEmail: admin.email }, submittedAt) } },
        { session }
      );
      if (updated.modifiedCount !== 1) throw Object.assign(new Error('APPLICATION_CONFLICT'), { code: 'APPLICATION_CONFLICT' });
      const adminUpdated = await User.updateOne({ _id: admin._id, email: admin.email, ...pendingInitialAdminFilter }, {
        $set: { name: value.adminName, phone: value.adminPhone }, $unset: { activationTokenHash: 1, activationTokenExpiresAt: 1 },
      }, { session });
      if (adminUpdated.matchedCount !== 1) throw Object.assign(new Error('APPLICATION_CONFLICT'), { code: 'APPLICATION_CONFLICT' });
      await EmailOutbox.updateMany({ applicationId: application._id, status: { $in: ['PENDING', 'RETRYING'] } }, { $set: { status: 'CANCELLED' } }, { session });
    });
    return res.status(200).json({ status: 'success', application: { referenceId: req.applicant.referenceId, status: 'PENDING' }, message: 'Corrected application resubmitted for review.' });
  } catch (error) {
    if (error.code === 'APPLICATION_CONFLICT') return res.status(409).json({ status: 'error', message: 'The application changed while you were submitting. Check its current status.' });
    if (error.code === 'APPLICATION_NOT_ELIGIBLE') return res.status(409).json({ status: 'error', message: 'This application cannot be resubmitted.' });
    if (error.code === 11000) return res.status(409).json({ status: 'error', message: 'An application or account already exists for one of the submitted contacts.' });
    return safeFailure(next);
  }
}

function genericVerificationResponse(res) {
  return res.status(202).json({ status: 'success', message: 'If the details match, use the registered initial administrator email to continue verification.' });
}

async function resendApplicantVerification(req, res, next) {
  const referenceId = String(req.body?.referenceId || '').trim().toUpperCase();
  const email = normalizeEmail(req.body?.email);
  if (!/^APP-[A-Z\d]{6}$/.test(referenceId) || !/^\S+@\S+\.\S+$/.test(email)) {
    return res.status(400).json({ status: 'error', message: 'Provide a valid application reference and email.' });
  }
  let shouldDrain = false;
  try {
    await transaction(async (session) => {
      shouldDrain = false;
      const application = await SchoolApplication.findOne({ referenceId }).session(session).lean();
      if (!application) return;
      const admin = await User.findOne({ _id: application.initialAdminId, email, ...pendingInitialAdminFilter }).select('_id email').session(session).lean();
      if (!admin) return;
      const existing = await ApplicantAuthorization.findOne({ applicationId: application._id }).session(session).lean();
      const now = new Date();
      if (existing?.sessionExpiresAt > now && !existing.sessionRevokedAt) return;
      const previousGeneration = existing?.verificationGeneration || 0;
      const generation = previousGeneration + 1;
      const token = generateApplicantVerificationToken();
      const verificationOutboxContext = { purpose: 'APPLICANT_VERIFICATION', applicationId: application._id, userId: admin._id, generation, to: admin.email };
      if (existing) {
        const result = await ApplicantAuthorization.updateOne({ _id: existing._id, verificationGeneration: previousGeneration }, {
          $set: { initialAdminId: admin._id, verificationTokenHash: hashApplicantToken(token), verificationExpiresAt: new Date(now.getTime() + APPLICANT_VERIFICATION_TTL_MS), verificationGeneration: generation, sessionRevokedAt: now },
          $unset: { verifiedAt: 1, sessionTokenHash: 1, sessionExpiresAt: 1 },
        }, { session });
        if (result.modifiedCount !== 1) throw Object.assign(new Error('VERIFICATION_CONFLICT'), { code: 'VERIFICATION_CONFLICT' });
      } else {
        await ApplicantAuthorization.create([{
          applicationId: application._id, initialAdminId: admin._id,
          verificationTokenHash: hashApplicantToken(token), verificationExpiresAt: new Date(now.getTime() + APPLICANT_VERIFICATION_TTL_MS), verificationGeneration: generation,
        }], { session });
      }
      await EmailOutbox.updateMany({ applicationId: application._id, purpose: 'APPLICANT_VERIFICATION', status: { $in: ['PENDING', 'RETRYING'] } }, { $set: { status: 'CANCELLED' } }, { session });
      await EmailOutbox.create([{
        idempotencyKey: `${application._id}:applicant-verification:${generation}`,
        applicationId: application._id, userId: admin._id, purpose: 'APPLICANT_VERIFICATION', to: admin.email,
        generation, ...encryptActivationToken(token, undefined, verificationOutboxContext), status: 'PENDING', attempts: 0,
      }], { session });
      shouldDrain = true;
    });
    if (shouldDrain) setImmediate(() => { void drainActivationOutbox(); });
    return genericVerificationResponse(res);
  } catch (error) {
    console.error('Applicant verification request failed:', String(error.code || 'VERIFICATION_REQUEST_FAILED'));
    return genericVerificationResponse(res);
  }
}

async function verifyApplicantEmail(req, res, next) {
  const token = req.body?.token;
  if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body) || Object.keys(req.body).some((key) => key !== 'token') || typeof token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(token)) {
    return res.status(400).json({ status: 'error', message: 'Verification link is invalid or expired. Request a new link.' });
  }
  const tokenHash = hashApplicantToken(token);
  const sessionToken = generateApplicantSessionToken();
  const now = new Date();
  let referenceId;
  try {
    await transaction(async (session) => {
      const authorization = await ApplicantAuthorization.findOne({ verificationTokenHash: tokenHash, verificationExpiresAt: { $gt: now }, verifiedAt: { $exists: false } }).session(session).lean();
      if (!authorization) throw Object.assign(new Error('INVALID_VERIFICATION'), { code: 'INVALID_VERIFICATION' });
      const application = await SchoolApplication.findOne({ _id: authorization.applicationId, initialAdminId: authorization.initialAdminId }).session(session).lean();
      const admin = await User.findOne({ _id: authorization.initialAdminId, ...pendingInitialAdminFilter }).select('_id email').session(session).lean();
      if (!application || !admin) throw Object.assign(new Error('INVALID_VERIFICATION'), { code: 'INVALID_VERIFICATION' });
      const updated = await ApplicantAuthorization.updateOne({
        _id: authorization._id, verificationTokenHash: tokenHash,
        verificationExpiresAt: { $gt: now }, verificationGeneration: authorization.verificationGeneration,
        verifiedAt: { $exists: false },
      }, {
        $set: { verifiedAt: now, sessionTokenHash: hashApplicantToken(sessionToken), sessionExpiresAt: new Date(now.getTime() + APPLICANT_SESSION_TTL_MS) },
        $unset: { verificationTokenHash: 1, verificationExpiresAt: 1, sessionRevokedAt: 1 },
      }, { session });
      if (updated.modifiedCount !== 1) throw Object.assign(new Error('INVALID_VERIFICATION'), { code: 'INVALID_VERIFICATION' });
      await EmailOutbox.updateMany({ applicationId: application._id, purpose: 'APPLICANT_VERIFICATION', generation: authorization.verificationGeneration, status: { $in: ['PENDING', 'RETRYING', 'PROCESSING'] } }, { $set: { status: 'CANCELLED' } }, { session });
      referenceId = application.referenceId;
    });
    return res.status(200).json({ status: 'success', applicantSession: sessionToken, expiresAt: new Date(now.getTime() + APPLICANT_SESSION_TTL_MS), referenceId });
  } catch (error) {
    if (error.code === 'INVALID_VERIFICATION') return res.status(400).json({ status: 'error', message: 'Verification link is invalid, expired, or already used. Request a new link.' });
    return safeFailure(next);
  }
}

async function enqueueActivation(session, application, admin, encryptToken = encryptActivationToken) {
  const token = generateActivationToken();
  const generation = (application.activationGeneration || 0) + 1;
  const outboxContext = { purpose: 'ADMIN_ACTIVATION', applicationId: application._id, userId: admin._id, generation, to: admin.email };
  const encrypted = encryptToken(token, undefined, outboxContext);
  const expiresAt = new Date(Date.now() + ACTIVATION_TTL_MS);
  const result = await User.updateOne({ _id: admin._id, ...pendingInitialAdminFilter }, {
    $set: { activationTokenHash: hashActivationToken(token), activationTokenExpiresAt: expiresAt, activationGeneration: generation },
  }, { session });
  if (result.modifiedCount !== 1) throw Object.assign(new Error('ADMIN_NOT_ELIGIBLE'), { code: 'ADMIN_NOT_ELIGIBLE' });
  application.activationGeneration = generation;
  application.activationDeliveryStatus = 'PENDING';
  application.activationDeliveryUpdatedAt = new Date();
  await SchoolApplication.updateOne({ _id: application._id }, {
    $set: { activationGeneration: generation, activationDeliveryStatus: 'PENDING', activationDeliveryUpdatedAt: new Date() },
  }, { session });
  await EmailOutbox.create([{
    idempotencyKey: `${application._id}:activation:${generation}`, applicationId: application._id,
    userId: admin._id, to: admin.email, generation, ...encrypted, status: 'PENDING', attempts: 0,
  }], { session });
}

async function approveSchoolApplication(req, res, next, { encryptToken = encryptActivationToken } = {}) {
  const decision = req.body?.decision;
  const reason = req.body?.reason;
  if (!['APPROVED', 'REJECTED'].includes(decision) || (decision === 'REJECTED' && (typeof reason !== 'string' || !reason.trim() || reason.trim().length > 500))) {
    return res.status(400).json({ status: 'error', message: 'Provide a valid decision and a rejection reason when rejecting.' });
  }
  if (decision === 'APPROVED' && reason !== undefined && (typeof reason !== 'string' || reason.trim().length > 500)) return res.status(400).json({ status: 'error', message: 'Invalid decision reason.' });
  if (!mongoose.Types.ObjectId.isValid(req.params.applicationId)) return res.status(400).json({ status: 'error', message: 'Invalid application ID.' });
  try {
    let shouldDrain = false;
    let response;
    await transaction(async (session) => {
      const application = await SchoolApplication.findById(req.params.applicationId).session(session);
      if (!application) throw Object.assign(new Error('APPLICATION_CONFLICT'), { code: 'APPLICATION_CONFLICT' });
      const school = await School.findOneAndUpdate({ _id: application.schoolId, approvalStatus: 'PENDING' }, {
        $set: decision === 'APPROVED'
          ? { approvalStatus: 'APPROVED', approvedAt: new Date(), approvedBy: req.user.id }
          : { approvalStatus: 'REJECTED', rejectedAt: new Date(), rejectedBy: req.user.id, rejectionReason: reason.trim() },
      }, { new: true, runValidators: true, session });
      if (!school) throw Object.assign(new Error('APPLICATION_CONFLICT'), { code: 'APPLICATION_CONFLICT' });
      const admin = await User.findById(application.initialAdminId).select('_id email isActive isActivated').session(session);
      const actedAt = new Date();
      application.reviewHistory.push({ decision, actorId: req.user.id, actedAt, reason: decision === 'REJECTED' ? reason.trim() : undefined, submissionNumber: application.submissionHistory.length });
      if (decision === 'APPROVED') {
        if (!isPendingInitialAdmin(admin)) throw Object.assign(new Error('ADMIN_NOT_ELIGIBLE'), { code: 'ADMIN_NOT_ELIGIBLE' });
        await enqueueActivation(session, application, admin, encryptToken);
        shouldDrain = true;
      }
      await application.save({ session });
      response = { id: application._id.toString(), referenceId: application.referenceId, status: decision, activationDeliveryStatus: application.activationDeliveryStatus, submissionHistory: application.submissionHistory, reviewHistory: application.reviewHistory };
    });
    if (shouldDrain) setImmediate(() => { void drainActivationOutbox(); });
    return res.status(200).json({ status: 'success', application: response });
  } catch (error) {
    if (error.code === 'APPLICATION_CONFLICT') return res.status(409).json({ status: 'error', message: 'The application is no longer pending.' });
    if (error.code === 'ADMIN_NOT_ELIGIBLE') return res.status(409).json({ status: 'error', message: 'The initial School Admin is not eligible for activation.' });
    return safeFailure(next);
  }
}

async function listPendingApplications(req, res, next) {
  try {
    const applications = await SchoolApplication.find().populate({ path: 'schoolId', match: { approvalStatus: 'PENDING' }, select: 'name address contactEmail contactPhone schoolCode approvalStatus createdAt' }).populate({ path: 'initialAdminId', select: 'name email phone isActive isActivated' }).sort({ submittedAt: 1, _id: 1 }).lean();
    const data = applications.filter((item) => item.schoolId && item.initialAdminId).map((item) => ({
      id: item._id.toString(), referenceId: item.referenceId, submittedAt: item.submittedAt,
      school: { name: item.schoolId.name, address: item.schoolId.address, contactEmail: item.schoolId.contactEmail, contactPhone: item.schoolId.contactPhone, schoolCode: item.schoolId.schoolCode },
      initialAdmin: { name: item.initialAdminId.name, email: item.initialAdminId.email, phone: item.initialAdminId.phone, isActivated: item.initialAdminId.isActivated !== false },
      submissionHistory: item.submissionHistory, reviewHistory: item.reviewHistory,
      activationDeliveryStatus: item.activationDeliveryStatus,
    }));
    return res.status(200).json({ status: 'success', applications: data });
  } catch { return safeFailure(next, 'Unable to retrieve school applications.'); }
}

async function getApplicationForReview(req, res, next) {
  if (!mongoose.Types.ObjectId.isValid(req.params.applicationId)) return res.status(400).json({ status: 'error', message: 'Invalid application ID.' });
  try {
    const item = await SchoolApplication.findById(req.params.applicationId).populate({ path: 'schoolId', select: 'name address contactEmail contactPhone schoolCode approvalStatus createdAt' }).populate({ path: 'initialAdminId', select: 'name email phone isActive isActivated' }).lean();
    if (!item || !item.schoolId || !item.initialAdminId) return res.status(404).json({ status: 'error', message: 'Application was not found.' });
    return res.status(200).json({ status: 'success', application: {
      id: item._id.toString(), referenceId: item.referenceId, status: item.schoolId.approvalStatus || 'APPROVED', submittedAt: item.submittedAt,
      school: { name: item.schoolId.name, address: item.schoolId.address, contactEmail: item.schoolId.contactEmail, contactPhone: item.schoolId.contactPhone, schoolCode: item.schoolId.schoolCode },
      initialAdmin: { name: item.initialAdminId.name, email: item.initialAdminId.email, phone: item.initialAdminId.phone, isActivated: item.initialAdminId.isActivated !== false },
      submissionHistory: item.submissionHistory, reviewHistory: item.reviewHistory, activationDeliveryStatus: item.activationDeliveryStatus,
    } });
  } catch { return safeFailure(next, 'Unable to retrieve school application.'); }
}

async function resendActivation(req, res, next, { encryptToken = encryptActivationToken } = {}) {
  if (!req.applicant?.applicationId || !req.applicant?.initialAdminId) return res.status(401).json({ status: 'error', message: 'Applicant verification is required.' });
  try {
    await transaction(async (session) => {
      const application = await SchoolApplication.findOne({ _id: req.applicant.applicationId, initialAdminId: req.applicant.initialAdminId }).session(session).lean();
      const admin = application ? await User.findOne({ _id: application.initialAdminId, ...pendingInitialAdminFilter }).select('_id email').session(session).lean() : null;
      if (!application || !admin) throw Object.assign(new Error('RESEND_NOT_ELIGIBLE'), { code: 'RESEND_NOT_ELIGIBLE' });
      const school = await School.findOne({ _id: application.schoolId, approvalStatus: 'APPROVED' }).session(session).lean();
      if (!school) throw Object.assign(new Error('RESEND_NOT_ELIGIBLE'), { code: 'RESEND_NOT_ELIGIBLE' });
      const generation = (application.activationGeneration || 0) + 1;
      const token = generateActivationToken();
      const outboxContext = { purpose: 'ADMIN_ACTIVATION', applicationId: application._id, userId: admin._id, generation, to: admin.email };
      const encrypted = encryptToken(token, undefined, outboxContext);
      const updated = await User.updateOne({ _id: admin._id, ...pendingInitialAdminFilter }, {
        $set: { activationGeneration: generation, activationTokenHash: hashActivationToken(token), activationTokenExpiresAt: new Date(Date.now() + ACTIVATION_TTL_MS) },
      }, { session });
      if (updated.modifiedCount !== 1) throw Object.assign(new Error('RESEND_NOT_ELIGIBLE'), { code: 'RESEND_NOT_ELIGIBLE' });
      await EmailOutbox.updateMany({ applicationId: application._id, purpose: 'ADMIN_ACTIVATION', status: { $in: ['PENDING', 'RETRYING'] } }, { $set: { status: 'CANCELLED' } }, { session });
      const applicationUpdated = await SchoolApplication.updateOne({ _id: application._id, activationGeneration: application.activationGeneration || 0 }, {
        $set: { activationGeneration: generation, activationDeliveryStatus: 'PENDING', activationDeliveryUpdatedAt: new Date() },
      }, { session });
      if (applicationUpdated.modifiedCount !== 1) throw Object.assign(new Error('RESEND_NOT_ELIGIBLE'), { code: 'RESEND_NOT_ELIGIBLE' });
      await EmailOutbox.create([{
        idempotencyKey: `${application._id}:activation:${generation}`, applicationId: application._id,
        userId: admin._id, to: admin.email, generation, ...encrypted, status: 'PENDING', attempts: 0,
      }], { session });
    });
    setImmediate(() => { void drainActivationOutbox(); });
    return res.status(200).json({ status: 'success', message: 'If the details match an approved application, an activation email request can be queued.' });
  } catch (error) {
    if (error.code === 'RESEND_NOT_ELIGIBLE') return res.status(200).json({ status: 'success', message: 'If the details match an approved application, an activation email request can be queued.' });
    return safeFailure(next);
  }
}

async function activateInitialAdmin(req, res, next) {
  const body = req.body;
  if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).some((key) => !['token', 'password', 'confirmPassword'].includes(key)) || typeof body.token !== 'string' || body.token.length < 32 || !isStrongPassword(body.password) || body.password !== body.confirmPassword) {
    return res.status(400).json({ status: 'error', message: 'Provide a valid activation token and matching strong password.' });
  }
  const now = new Date();
  const tokenHash = hashActivationToken(body.token);
  try {
    await transaction(async (session) => {
      const admin = await User.findOne({ activationTokenHash: tokenHash, activationTokenExpiresAt: { $gt: now }, ...pendingInitialAdminFilter }).select('+password +activationTokenHash').session(session);
      if (!admin) throw Object.assign(new Error('INVALID_ACTIVATION'), { code: 'INVALID_ACTIVATION' });
      if (!isPendingInitialAdmin(admin)) throw Object.assign(new Error('INVALID_ACTIVATION'), { code: 'INVALID_ACTIVATION' });
      if (await comparePassword(body.password, admin.password)) return Promise.reject(Object.assign(new Error('PASSWORD_REUSE'), { code: 'PASSWORD_REUSE' }));
      const school = await School.findOne({ _id: admin.schoolId, approvalStatus: 'APPROVED' }).session(session).lean();
      if (!school) throw Object.assign(new Error('INVALID_ACTIVATION'), { code: 'INVALID_ACTIVATION' });
      const result = await User.updateOne({
        _id: admin._id, isActive: admin.isActive, isActivated: false,
        activationTokenHash: tokenHash, activationTokenExpiresAt: { $gt: now }, schoolId: school._id,
      }, {
        $set: { password: await hashPassword(body.password), isActive: true, isActivated: true, activatedAt: now, mustChangePassword: false },
        $unset: { activationTokenHash: 1, activationTokenExpiresAt: 1 }, $inc: { tokenVersion: 1 },
      }, { session, runValidators: true });
      if (result.modifiedCount !== 1) throw Object.assign(new Error('INVALID_ACTIVATION'), { code: 'INVALID_ACTIVATION' });
      await EmailOutbox.updateMany({ userId: admin._id, status: { $in: ['PENDING', 'RETRYING', 'PROCESSING'] } }, { $set: { status: 'CANCELLED' } }, { session });
      const applicantApplication = await SchoolApplication.findOne({ initialAdminId: admin._id }).select('_id').session(session).lean();
      if (applicantApplication) await ApplicantAuthorization.updateOne({ applicationId: applicantApplication._id }, {
        $set: { sessionRevokedAt: now },
        $unset: { sessionTokenHash: 1, sessionExpiresAt: 1, verificationTokenHash: 1, verificationExpiresAt: 1 },
      }, { session });
    });
    return res.status(200).json({ status: 'success', message: 'Account activated. You may now sign in.' });
  } catch (error) {
    if (error.code === 'INVALID_ACTIVATION') return res.status(400).json({ status: 'error', message: 'Activation link is invalid, expired, already used, or unavailable.' });
    if (error.code === 'PASSWORD_REUSE') return res.status(400).json({ status: 'error', message: 'Choose a password different from the current password.' });
    return safeFailure(next);
  }
}

module.exports = {
  activateInitialAdmin, approveSchoolApplication, getApplicationForReview, getApplicationStatus,
  listPendingApplications, registerSchoolApplication, resendActivation, resendApplicantVerification,
  resubmitApplication, revokeApplicantSession, verifyApplicantEmail,
};
