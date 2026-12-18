const crypto = require('crypto');
const { env } = require('../config/env');
const { UnauthorizedError, ForbiddenError, AppError } = require('../utils/errors');

/**
 * Performs timing-safe verification of the X-Recovery-Key header against ADMIN_RECOVERY_KEY.
 *
 * @param {string} headerVal
 * @returns {boolean}
 */
function verifyRecoveryKeyHeader(headerVal) {
  const configuredKey = process.env.ADMIN_RECOVERY_KEY || env.adminRecoveryKey;
  if (!configuredKey || typeof headerVal !== 'string' || !headerVal) {
    return false;
  }

  const expectedBuf = Buffer.from(configuredKey, 'utf8');
  const providedBuf = Buffer.from(headerVal, 'utf8');

  if (expectedBuf.length !== providedBuf.length) {
    return false;
  }

  return crypto.timingSafeEqual(expectedBuf, providedBuf);
}

/**
 * Middleware protecting emergency admin password recovery endpoints with X-Recovery-Key.
 */
function requireRecoveryKey(req, res, next) {
  const configuredKey = process.env.ADMIN_RECOVERY_KEY || env.adminRecoveryKey;
  if (!configuredKey) {
    return next(
      new AppError(
        'Fitur pemulihan darurat belum dikonfigurasi di server.',
        'RECOVERY_NOT_CONFIGURED',
        503
      )
    );
  }

  const provided = req.headers['x-recovery-key'];
  if (!provided || typeof provided !== 'string') {
    return next(new UnauthorizedError('Header X-Recovery-Key tidak ditemukan.'));
  }

  if (!verifyRecoveryKeyHeader(provided)) {
    return next(new ForbiddenError('X-Recovery-Key tidak valid.'));
  }

  return next();
}

module.exports = {
  verifyRecoveryKeyHeader,
  requireRecoveryKey,
};
