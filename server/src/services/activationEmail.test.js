const test = require('node:test');
const assert = require('node:assert/strict');
const { sendActivationEmail } = require('./activationEmail');

test('Resend adapter reports accepted delivery only after provider success and targets the requested recipient', async () => {
  let request;
  const result = await sendActivationEmail(
    { to: 'admin@example.org', activationUrl: 'https://gramattend.example/activate?token=opaque-test-token' },
    { RESEND_API_KEY: 'test-only-provider-key', ACTIVATION_EMAIL_FROM: 'noreply@example.org' },
    async (...args) => { request = args; return { ok: true, async json() { return { id: 'provider-message-test' }; } }; }
  );
  assert.deepEqual(result, { accepted: true, providerId: 'provider-message-test' });
  assert.equal(request[0], 'https://api.resend.com/emails');
  assert.deepEqual(JSON.parse(request[1].body).to, ['admin@example.org']);
  assert.match(JSON.parse(request[1].body).html, /opaque-test-token/);
});

test('Resend adapter fails closed when the provider is not configured', async () => {
  await assert.rejects(sendActivationEmail({ to: 'admin@example.org', activationUrl: 'https://example.org/activate' }, {}), { code: 'EMAIL_NOT_CONFIGURED' });
});

test('Resend adapter does not report provider rejection as accepted delivery', async () => {
  await assert.rejects(sendActivationEmail(
    { to: 'admin@example.org', activationUrl: 'https://example.org/activate' },
    { RESEND_API_KEY: 'test-only-provider-key', ACTIVATION_EMAIL_FROM: 'noreply@example.org' },
    async () => ({ ok: false, status: 503 })
  ), { code: 'EMAIL_PROVIDER_503' });
});
