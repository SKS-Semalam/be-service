const express = require('express');
const { loginSchema } = require('../validators/auth.validator');
const { loginAdmin } = require('../services/auth.service');
const { loginLimiter } = require('../middlewares/rateLimiter');

const router = express.Router();

/**
 * POST /api/v1/auth/login
 */
router.post('/login', loginLimiter, async (req, res) => {
  const { username, password } = loginSchema.parse(req.body);
  const result = await loginAdmin(username, password);
  res.status(200).json(result);
});

module.exports = router;
