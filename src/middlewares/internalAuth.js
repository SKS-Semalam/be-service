const crypto = require('crypto');
const { env } = require('../config/env');
const { requireAuth } = require('./auth');
const { UnauthorizedError, ForbiddenError } = require('../utils/errors');

/**
 * Performs timing-safe verification of the X-Internal-Key header.
 * Returns true if the header matches INTERNAL_API_KEY, false otherwise.
 */
function verifyInternalKeyHeader(headerVal) {
  const configuredKey = process.env.INTERNAL_API_KEY || env.internalApiKey;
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
 * Requires a valid X-Internal-Key header from FastAPI AI/ML service.
 */
function requireInternalKey(req, res, next) {
  const configuredKey = process.env.INTERNAL_API_KEY || env.internalApiKey;
  if (!configuredKey) {
    return next(new UnauthorizedError('INTERNAL_API_KEY belum dikonfigurasi.'));
  }

  const provided = req.headers['x-internal-key'];
  if (!provided || typeof provided !== 'string') {
    return next(new UnauthorizedError('Header X-Internal-Key tidak ditemukan.'));
  }

  if (!verifyInternalKeyHeader(provided)) {
    return next(new ForbiddenError('X-Internal-Key tidak valid.'));
  }

  req.auth = {
    type: 'internal_service',
    service: 'ai-ml',
  };
  return next();
}

/**
 * Allows either Admin JWT (Authorization: Bearer ...) or FastAPI X-Internal-Key.
 */
function requireAuthOrInternalKey(req, res, next) {
  const internalKey = req.headers['x-internal-key'];
  if (internalKey !== undefined) {
    return requireInternalKey(req, res, next);
  }

  return requireAuth(req, res, (err) => {
    if (err) return next(err);
    req.auth = {
      type: 'admin',
      user: req.user,
    };
    return next();
  });
}

module.exports = {
  verifyInternalKeyHeader,
  requireInternalKey,
  requireAuthOrInternalKey,
};
