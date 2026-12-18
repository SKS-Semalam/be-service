const express = require('express');
const {
  loginSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
  recoveryResetPasswordSchema,
  updateProfileSchema,
  changePasswordSchema,
} = require('../validators/auth.validator');
const {
  loginAdmin,
  requestPasswordReset,
  confirmPasswordReset,
  recoveryResetPassword,
  getAdminProfile,
  updateAdminProfile,
  changeAdminPassword,
} = require('../services/auth.service');
const {
  loginLimiter,
  apiLimiter,
  forgotPasswordLimiter,
  passwordResetLimiter,
} = require('../middlewares/rateLimiter');
const { requireAuth } = require('../middlewares/auth');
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
 * GET /api/v1/auth/profile
 */
router.get('/profile', apiLimiter, requireAuth, async (req, res) => {
  const data = await getAdminProfile(req.user.id);
  res.status(200).json({ data });
});

/**
 * PATCH /api/v1/auth/profile
 */
router.patch('/profile', apiLimiter, requireAuth, async (req, res) => {
  const { username, phone_number: phoneNumber } = updateProfileSchema.parse(req.body);
  const data = await updateAdminProfile(req.user.id, { username, phoneNumber });
  res.status(200).json({ data });
});

/**
 * POST /api/v1/auth/change-password
 */
router.post('/change-password', passwordResetLimiter, requireAuth, async (req, res) => {
  const { current_password: currentPassword, new_password: newPassword } =
    changePasswordSchema.parse(req.body);
  const data = await changeAdminPassword(req.user.id, { currentPassword, newPassword });
  res.status(200).json({ data });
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
