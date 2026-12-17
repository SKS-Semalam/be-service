const crypto = require('crypto');
const express = require('express');
const { env } = require('../config/env');
const { verifyWhatsAppSignature, verifyWahaWebhook } = require('../middlewares/webhookAuth');
const {
  extractMessagesFromWebhook,
  extractMessagesFromWahaWebhook,
  persistIncomingMessage,
  processIncomingMessage,
} = require('../services/whatsapp.service');

const router = express.Router();

function verifyTokenTimingSafe(provided, expected) {
  if (typeof provided !== 'string' || !expected) return false;
  const providedBuf = Buffer.from(provided, 'utf8');
  const expectedBuf = Buffer.from(expected, 'utf8');
  if (providedBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(providedBuf, expectedBuf);
}

/**
 * GET /webhook/whatsapp
 * Meta WhatsApp Cloud API webhook verification handshake.
 */
router.get('/whatsapp', (req, res) => {
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];

  if (
    mode === 'subscribe' &&
    verifyTokenTimingSafe(token, env.whatsappVerifyToken) &&
    challenge !== undefined
  ) {
    return res.status(200).send(String(challenge));
  }

  return res.status(403).json({
    error: {
      code: 'FORBIDDEN',
      message: 'Verifikasi webhook gagal.',
      request_id: req.requestId || 'unknown',
    },
  });
});

/**
 * POST /webhook/whatsapp
 * Verifies X-Hub-Signature-256, persists incoming message idempotently,
 * responds 200 immediately (< 3s), and orchestrates AI/ML asynchronously.
 */
router.post('/whatsapp', verifyWhatsAppSignature, async (req, res) => {
  const messages = extractMessagesFromWebhook(req.body);
  const toProcess = [];

  for (const msg of messages) {
    const persisted = await persistIncomingMessage(msg);
    if (!persisted.isDuplicate && persisted.chatMessage) {
      toProcess.push({ ...persisted, msg, requestId: req.requestId });
    }
  }

  // Reply 200 to Meta immediately after durable DB persistence
  res.status(200).json({ status: 'received', queued: toProcess.length });

  // Async processing after response is sent
  for (const item of toProcess) {
    setImmediate(() => {
      processIncomingMessage(item).catch((err) => {
        console.error(`[${item.requestId || 'wa'}] Async orchestration error:`, err);
      });
    });
  }
});

/**
 * POST /webhook/waha
 * Receives WAHA (WhatsApp HTTP API) message events, persists idempotently,
 * replies 200 immediately, and runs AI/ML orchestration asynchronously.
 */
router.post('/waha', verifyWahaWebhook, async (req, res) => {
  const messages = extractMessagesFromWahaWebhook(req.body);
  const toProcess = [];

  for (const msg of messages) {
    const persisted = await persistIncomingMessage(msg);
    if (!persisted.isDuplicate && persisted.chatMessage) {
      toProcess.push({ ...persisted, msg, requestId: req.requestId });
    }
  }

  res.status(200).json({ status: 'received', queued: toProcess.length });

  for (const item of toProcess) {
    setImmediate(() => {
      processIncomingMessage(item).catch((err) => {
        console.error(`[${item.requestId || 'waha'}] Async orchestration error:`, err);
      });
    });
  }
});

module.exports = router;
