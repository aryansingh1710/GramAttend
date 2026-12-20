const { rateLimit } = require('express-rate-limit');
const crypto = require('node:crypto');

function publicLimiter(limit) {
  return rateLimit({ windowMs: 15 * 60 * 1000, limit, standardHeaders: true, legacyHeaders: false,
    message: { status: 'error', message: 'Too many requests. Please try again later.' } });
}

function identityLimiter(limit) {
  return rateLimit({ windowMs: 60 * 60 * 1000, limit, standardHeaders: true, legacyHeaders: false,
    keyGenerator(req) {
      const identity = req.applicant?.applicationId
        ? `application:${String(req.applicant.applicationId)}`
        : req.body?.token
          ? `token:${String(req.body.token)}`
          : `${String(req.body?.referenceId || '').trim().toUpperCase()}|${String(req.body?.email || req.body?.adminEmail || req.body?.schoolContactEmail || '').trim().toLowerCase()}`;
      return crypto.createHash('sha256').update(identity).digest('hex');
    },
    message: { status: 'error', message: 'Too many requests. Please try again later.' } });
}

module.exports = { identityLimiter, publicLimiter };
