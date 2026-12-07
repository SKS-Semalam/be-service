const express = require('express');
const { requireAuth } = require('../middlewares/auth');
const { apiLimiter } = require('../middlewares/rateLimiter');
const { exportQuerySchema } = require('../validators/export.validator');
const { generateManifestExport } = require('../services/export.service');

const router = express.Router();

/**
 * GET /api/v1/export
 */
router.get('/', requireAuth, apiLimiter, async (req, res) => {
  const query = exportQuerySchema.parse(req.query);
  const result = await generateManifestExport(query);

  res.setHeader('Content-Type', result.contentType);
  res.setHeader('Content-Disposition', `attachment; filename="${result.filename}"`);
  res.status(200).send(result.buffer);
});

module.exports = router;
