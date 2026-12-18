const rateLimit = require('express-rate-limit');

function rateLimitHandler(req, res) {
  res.status(429).json({
    error: {
      code: 'RATE_LIMITED',
      message: 'Terlalu banyak permintaan. Silakan coba lagi sebentar lagi.',
      request_id: req.requestId || 'unknown',
    },
  });
}

/**
 * Login rate limiter: 5 requests per minute per IP (API_CONTRACT.md section 10).
 */
const loginLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  handler: rateLimitHandler,
});

/**
 * Dashboard API rate limiter: 100 requests per minute per IP/user (API_CONTRACT.md section 10).
 */
const apiLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 100,
  standardHeaders: true,
  legacyHeaders: false,
  handler: rateLimitHandler,
});

/**
 * Forgot-password OTP request limiter: 3 requests per 15 minutes per IP.
 */
const forgotPasswordLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 3,
  standardHeaders: true,
  legacyHeaders: false,
  handler: rateLimitHandler,
});

/**
 * Password reset / recovery limiter: 5 requests per 15 minutes per IP.
 */
const passwordResetLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  handler: rateLimitHandler,
});

module.exports = {
  loginLimiter,
  apiLimiter,
  forgotPasswordLimiter,
  passwordResetLimiter,
};
