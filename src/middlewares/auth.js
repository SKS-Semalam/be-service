const jwt = require('jsonwebtoken');
const { env } = require('../config/env');
const { UnauthorizedError } = require('../utils/errors');

/**
 * Verifies Authorization: Bearer <JWT> for admin dashboard endpoints.
 */
function requireAuth(req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return next(new UnauthorizedError('Token autentikasi tidak ditemukan.'));
  }

  const token = authHeader.slice(7).trim();
  if (!token) {
    return next(new UnauthorizedError('Token autentikasi kosong.'));
  }

  try {
    const decoded = jwt.verify(token, env.jwtSecret);
    req.user = {
      id: decoded.sub,
      username: decoded.username,
    };
    return next();
  } catch (err) {
    return next(new UnauthorizedError('Token tidak valid atau sudah kedaluwarsa.'));
  }
}

module.exports = { requireAuth };
