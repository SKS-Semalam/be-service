const express = require('express');
const { prisma } = require('../config/prisma');
const { checkAiHealth } = require('../services/ai.service');

const router = express.Router();

/**
 * GET /api/v1/health (and /api/health)
 * Supports ?ping=true for keep-alive without waking Neon/Supabase DB.
 */
router.get('/', async (req, res) => {
  const isKeepAlivePing = req.query.ping === 'true';

  let dbStatus = 'ok';
  if (!isKeepAlivePing) {
    try {
      await prisma.$queryRaw`SELECT 1`;
    } catch (err) {
      dbStatus = 'down';
    }
  }

  const aiStatus = isKeepAlivePing ? 'ok' : await checkAiHealth();

  res.status(200).json({
    status: dbStatus === 'ok' ? 'ok' : 'degraded',
    db: dbStatus,
    ai_service: aiStatus,
    time: new Date().toISOString(),
  });
});

module.exports = router;
