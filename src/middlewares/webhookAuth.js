const crypto = require('crypto');
const { env } = require('../config/env');
const { ForbiddenError, UnauthorizedError } = require('../utils/errors');

/**
 * Verifies Meta WhatsApp Cloud API X-Hub-Signature-256 against rawBody.
 * Signature format: sha256=<hex_digest>
 */
function verifyWhatsAppSignature(req, res, next) {
  if (!env.whatsappAppSecret) {
    return next(new UnauthorizedError('WHATSAPP_APP_SECRET belum dikonfigurasi.'));
  }

  const signature = req.headers['x-hub-signature-256'];
  if (!signature || typeof signature !== 'string' || !signature.startsWith('sha256=')) {
    return next(new ForbiddenError('Tanda tangan webhook tidak ada atau format salah.'));
  }

  const rawBody = req.rawBody;
  if (!rawBody) {
    return next(new ForbiddenError('Raw body tidak tersedia untuk verifikasi tanda tangan.'));
  }

  const expectedHex = crypto
    .createHmac('sha256', env.whatsappAppSecret)
    .update(rawBody)
    .digest('hex');

  const providedHex = signature.slice(7);
  const expectedBuf = Buffer.from(expectedHex, 'utf8');
  const providedBuf = Buffer.from(providedHex, 'utf8');

  if (expectedBuf.length !== providedBuf.length || !crypto.timingSafeEqual(expectedBuf, providedBuf)) {
    return next(new ForbiddenError('Tanda tangan webhook tidak valid.'));
  }

  return next();
}

/**
 * Optional verification for WAHA webhook requests when WAHA_WEBHOOK_SECRET is configured.
 * Supports X-Webhook-Hmac (SHA-256 hex) or X-Webhook-Secret header.
 */
function verifyWahaWebhook(req, res, next) {
  if (!env.wahaWebhookSecret) {
    return next();
  }

  const hmacHeader = req.headers['x-webhook-hmac'];
  if (hmacHeader && typeof hmacHeader === 'string' && req.rawBody) {
    const expectedHex = crypto
      .createHmac('sha256', env.wahaWebhookSecret)
      .update(req.rawBody)
      .digest('hex');
    const providedHex = hmacHeader.replace(/^sha256=/i, '');
    const expectedBuf = Buffer.from(expectedHex, 'utf8');
    const providedBuf = Buffer.from(providedHex, 'utf8');
    if (expectedBuf.length === providedBuf.length && crypto.timingSafeEqual(expectedBuf, providedBuf)) {
      return next();
    }
    return next(new ForbiddenError('Tanda tangan webhook WAHA tidak valid.'));
  }

  const secretHeader = req.headers['x-webhook-secret'];
  if (secretHeader && typeof secretHeader === 'string') {
    const expectedBuf = Buffer.from(env.wahaWebhookSecret, 'utf8');
    const providedBuf = Buffer.from(secretHeader, 'utf8');
    if (expectedBuf.length === providedBuf.length && crypto.timingSafeEqual(expectedBuf, providedBuf)) {
      return next();
    }
  }

  return next(new ForbiddenError('Otorisasi webhook WAHA tidak valid atau tidak ada.'));
}

module.exports = { verifyWhatsAppSignature, verifyWahaWebhook };
