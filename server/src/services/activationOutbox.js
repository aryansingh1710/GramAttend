const EmailOutbox = require('../models/EmailOutbox');
const SchoolApplication = require('../models/SchoolApplication');
const User = require('../models/User');
const ApplicantAuthorization = require('../models/ApplicantAuthorization');
const { decryptActivationToken } = require('../utils/schoolApplication');
const { sendActivationEmail, sendApplicantVerificationEmail } = require('./activationEmail');

const MAX_ATTEMPTS = 8;
let workerRunning = false;

function activationUrl(token, configuredBase = process.env.CLIENT_URL) {
  const base = configuredBase;
  if (!base) throw Object.assign(new Error('CLIENT_URL is not configured.'), { code: 'CLIENT_URL_NOT_CONFIGURED' });
  return `${base.replace(/\/$/, '')}/activate?token=${encodeURIComponent(token)}`;
}

function applicantVerificationUrl(token, configuredBase = process.env.CLIENT_URL) {
  const base = configuredBase;
  if (!base) throw Object.assign(new Error('CLIENT_URL is not configured.'), { code: 'CLIENT_URL_NOT_CONFIGURED' });
  return `${base.replace(/\/$/, '')}/applicant-verify#token=${encodeURIComponent(token)}`;
}

async function updateDelivery(applicationId, generation, status) {
  await SchoolApplication.updateOne({ _id: applicationId, activationGeneration: generation }, {
    $set: { activationDeliveryStatus: status, activationDeliveryUpdatedAt: new Date() },
  });
}

async function processOne({ clientUrl, decryptToken = decryptActivationToken, sendEmail = sendActivationEmail, sendVerificationEmail = sendApplicantVerificationEmail } = {}) {
  const now = new Date();
  const item = await EmailOutbox.findOneAndUpdate({
    $or: [
      { status: { $in: ['PENDING', 'RETRYING'] }, nextAttemptAt: { $lte: now } },
      { status: 'PROCESSING', leaseExpiresAt: { $lte: now } },
    ],
  }, { $set: { status: 'PROCESSING', leaseExpiresAt: new Date(now.getTime() + 60000) } }, {
    new: true, sort: { createdAt: 1 },
  }).select('+tokenCiphertext +tokenIv +tokenTag').lean();
  if (!item) return false;

  const application = await SchoolApplication.findById(item.applicationId).select('activationGeneration initialAdminId').lean();
  const user = await User.findById(item.userId).select('email isActive isActivated activationGeneration activationTokenExpiresAt').lean();
  let applicantAuthorization = null;
  if (item.purpose === 'APPLICANT_VERIFICATION') {
    applicantAuthorization = await ApplicantAuthorization.findOne({ applicationId: item.applicationId })
      .select('+verificationTokenHash verificationExpiresAt verificationGeneration verifiedAt').lean();
  }
  const applicantMessageIsCurrent = item.purpose !== 'APPLICANT_VERIFICATION' || Boolean(
    application && applicantAuthorization && applicantAuthorization.verificationTokenHash &&
    applicantAuthorization.verificationGeneration === item.generation &&
    applicantAuthorization.verificationExpiresAt > now && !applicantAuthorization.verifiedAt
  );
  const activationMessageIsCurrent = item.purpose === 'APPLICANT_VERIFICATION' || Boolean(
    application && application.activationGeneration === item.generation && user &&
    !user.isActivated && user.activationGeneration === item.generation
  );
  const initialAdminIsAwaitingActivation = user && typeof user.isActive === 'boolean' && user.isActivated === false;
  if (!applicantMessageIsCurrent || !activationMessageIsCurrent || !initialAdminIsAwaitingActivation ||
    !application || String(application.initialAdminId) !== String(item.userId) || String(user.email).toLowerCase() !== String(item.to).toLowerCase()) {
    await EmailOutbox.updateOne({ _id: item._id, status: 'PROCESSING' }, { $set: { status: 'CANCELLED' }, $unset: { leaseExpiresAt: 1 } });
    return true;
  }
  if (item.purpose !== 'APPLICANT_VERIFICATION' && (!user.activationTokenExpiresAt || user.activationTokenExpiresAt <= now)) {
    await EmailOutbox.updateOne({ _id: item._id, status: 'PROCESSING' }, { $set: { status: 'CANCELLED' }, $unset: { leaseExpiresAt: 1 } });
    if (item.purpose !== 'APPLICANT_VERIFICATION') await updateDelivery(item.applicationId, item.generation, 'FAILED');
    return true;
  }

  try {
    const token = decryptToken(item);
    if (item.purpose === 'APPLICANT_VERIFICATION') {
      await sendVerificationEmail({ to: item.to, verificationUrl: applicantVerificationUrl(token, clientUrl) });
    } else {
      await sendEmail({ to: item.to, activationUrl: activationUrl(token, clientUrl) });
    }
    await EmailOutbox.updateOne({ _id: item._id, status: 'PROCESSING', generation: item.generation }, {
      $set: { status: 'SENT', acceptedAt: new Date() }, $unset: { leaseExpiresAt: 1, lastErrorCode: 1 }, $inc: { attempts: 1 },
    });
    if (item.purpose !== 'APPLICANT_VERIFICATION') await updateDelivery(item.applicationId, item.generation, 'SENT');
  } catch (error) {
    const attempts = (item.attempts || 0) + 1;
    const terminal = attempts >= MAX_ATTEMPTS;
    const delayMs = Math.min(60 * 60 * 1000, 1000 * (2 ** Math.min(attempts, 12)));
    await EmailOutbox.updateOne({ _id: item._id, status: 'PROCESSING', generation: item.generation }, {
      $set: { status: terminal ? 'FAILED' : 'RETRYING', nextAttemptAt: new Date(Date.now() + delayMs), lastErrorCode: String(error.code || 'EMAIL_DELIVERY_FAILED').slice(0, 80) },
      $unset: { leaseExpiresAt: 1 }, $inc: { attempts: 1 },
    });
    if (item.purpose !== 'APPLICANT_VERIFICATION') await updateDelivery(item.applicationId, item.generation, terminal ? 'FAILED' : 'RETRYING');
  }
  return true;
}

async function drainActivationOutbox(dependencies = {}) {
  if (workerRunning) return;
  workerRunning = true;
  try {
    for (let count = 0; count < 20; count += 1) if (!(await processOne(dependencies))) break;
  } catch (error) {
    console.error('Activation outbox processing failed:', String(error.code || 'OUTBOX_ERROR'));
  } finally { workerRunning = false; }
}

function startActivationOutboxWorker() {
  const timer = setInterval(() => { void drainActivationOutbox(); }, 15000);
  timer.unref?.();
  void drainActivationOutbox();
  return timer;
}

module.exports = { applicantVerificationUrl, drainActivationOutbox, startActivationOutboxWorker };
