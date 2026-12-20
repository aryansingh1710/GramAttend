const RESEND_ENDPOINT = 'https://api.resend.com/emails';

async function sendEmail({ to, url, kind }, config = process.env, fetchImpl = global.fetch) {
  const apiKey = config.RESEND_API_KEY;
  const from = config.ACTIVATION_EMAIL_FROM;
  if (!apiKey || !from) {
    const error = new Error('Activation email provider is not configured.');
    error.code = 'EMAIL_NOT_CONFIGURED';
    throw error;
  }
  if (typeof fetchImpl !== 'function') throw new Error('The runtime does not provide HTTPS fetch support.');
  const response = await fetchImpl(RESEND_ENDPOINT, {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from, to: [to],
      subject: kind === 'APPLICANT_VERIFICATION' ? 'Verify your GramAttend school application email' : 'Activate your GramAttend School Admin account',
      html: kind === 'APPLICANT_VERIFICATION'
        ? `<p>Verify the initial administrator email for your GramAttend school application.</p><p><a href="${url}">Verify email ownership</a></p><p>This one-time link expires in one hour.</p>`
        : `<p>Your school application has been approved.</p><p><a href="${url}">Set your School Admin password</a></p><p>This one-time link expires in 24 hours.</p>` }),
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) {
    const error = new Error('Activation email provider did not accept the message.');
    error.code = `EMAIL_PROVIDER_${response.status}`;
    throw error;
  }
  const accepted = await response.json().catch(() => ({}));
  return { accepted: true, providerId: typeof accepted.id === 'string' ? accepted.id : undefined };
}

async function sendActivationEmail({ to, activationUrl }, config = process.env, fetchImpl = global.fetch) {
  return sendEmail({ to, url: activationUrl, kind: 'ADMIN_ACTIVATION' }, config, fetchImpl);
}

async function sendApplicantVerificationEmail({ to, verificationUrl }, config = process.env, fetchImpl = global.fetch) {
  return sendEmail({ to, url: verificationUrl, kind: 'APPLICANT_VERIFICATION' }, config, fetchImpl);
}

module.exports = { sendActivationEmail, sendApplicantVerificationEmail };
