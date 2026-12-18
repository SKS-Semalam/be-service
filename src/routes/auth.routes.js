const express = require('express');
const {
  loginSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
  recoveryResetPasswordSchema,
} = require('../validators/auth.validator');
const {
  loginAdmin,
  requestPasswordReset,
  confirmPasswordReset,
  recoveryResetPassword,
} = require('../services/auth.service');
const {
  loginLimiter,
  forgotPasswordLimiter,
  passwordResetLimiter,
} = require('../middlewares/rateLimiter');
const { requireRecoveryKey } = require('../middlewares/recoveryAuth');

const router = express.Router();

/**
 * POST /api/v1/auth/login
 */
router.post('/login', loginLimiter, async (req, res) => {
  const { username, password } = loginSchema.parse(req.body);
  const result = await loginAdmin(username, password);
  res.status(200).json(result);
});

/**
 * POST /api/v1/auth/forgot-password
 */
router.post('/forgot-password', forgotPasswordLimiter, async (req, res) => {
  const { username } = forgotPasswordSchema.parse(req.body);
  const data = await requestPasswordReset(username, {
    ip: req.ip,
    requestId: req.requestId,
  });
  res.status(200).json({ data });
});

/**
 * POST /api/v1/auth/reset-password
 */
router.post('/reset-password', passwordResetLimiter, async (req, res) => {
  const { username, otp, new_password: newPassword } = resetPasswordSchema.parse(req.body);
  const data = await confirmPasswordReset({ username, otp, newPassword });
  res.status(200).json({ data });
});

/**
 * POST /api/v1/auth/recovery-reset-password
 */
router.post(
  '/recovery-reset-password',
  passwordResetLimiter,
  requireRecoveryKey,
  async (req, res) => {
    const { username, new_password: newPassword } = recoveryResetPasswordSchema.parse(req.body);
    const data = await recoveryResetPassword({ username, newPassword });
    res.status(200).json({ data });
  }
);

module.exports = router;
