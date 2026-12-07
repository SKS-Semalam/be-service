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

module.exports = { verifyWhatsAppSignature };
