const MIN_JWT_SECRET_BYTES = 32;

function validateJwtSecret(env = process.env) {
  const secret = env && env.JWT_SECRET;

  if (typeof secret !== 'string' || secret.trim().length === 0) {
    throw new Error(
      'JWT_SECRET must be configured as a non-empty secret of at least 32 bytes.'
    );
  }

  if (Buffer.byteLength(secret, 'utf8') < MIN_JWT_SECRET_BYTES) {
    throw new Error('JWT_SECRET must be at least 32 bytes long.');
  }

  return secret;
}

module.exports = { MIN_JWT_SECRET_BYTES, validateJwtSecret };
