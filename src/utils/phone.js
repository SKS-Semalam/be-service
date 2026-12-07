/**
 * Normalizes a WhatsApp phone number to E.164 format with leading "+".
 * Meta webhook payloads omit "+" (e.g. "6281234561234"), whereas
 * schema.sql enforces ^\+[1-9][0-9]{6,14}$.
 *
 * @param {string} rawPhone
 * @returns {string}
 */
function toE164(rawPhone) {
  if (!rawPhone || typeof rawPhone !== 'string') {
    throw new Error('Invalid phone number');
  }
  const digits = rawPhone.replace(/[^\d]/g, '');
  if (!/^[1-9][0-9]{6,14}$/.test(digits)) {
    throw new Error('Phone number does not match E.164 digit constraints');
  }
  return `+${digits}`;
}

/**
 * Strips leading "+" for Meta WhatsApp Cloud API "to" field.
 *
 * @param {string} phone
 * @returns {string}
 */
function toWhatsAppId(phone) {
  return String(phone || '').replace(/^\+/, '');
}

/**
 * Masks a phone number for safe logging (SSOT 12.1 / schema.sql note 7).
 * Example: "+6281234561234" -> "+62812*****1234"
 *
 * @param {string} phone
 * @returns {string}
 */
function maskPhone(phone) {
  if (!phone) return '';
  const str = String(phone);
  if (str.length <= 7) return '***';
  return `${str.slice(0, 6)}*****${str.slice(-4)}`;
}

module.exports = { toE164, toWhatsAppId, maskPhone };
