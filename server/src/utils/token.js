const jwt = require('jsonwebtoken');
const { validateJwtSecret } = require('../config/jwtConfig');

function generateToken(payload) {
  const secret = validateJwtSecret();

  return jwt.sign(payload, secret, {
    algorithm: 'HS256',
    expiresIn: '1d',
  });
}

module.exports = { generateToken };
