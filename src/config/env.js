const dotenv = require('dotenv');

dotenv.config();

function parsePositiveInt(raw, fallback) {
  const parsed = parseInt(raw || '', 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

/**
 * Centralized application configuration.
 * All secrets are read from environment variables; never hardcode credentials.
 */
const env = {
  nodeEnv: process.env.NODE_ENV || 'development',
  port: parsePositiveInt(process.env.PORT, 3000),
  apiPrefix: process.env.API_PREFIX || '/api/v1',

  databaseUrl: process.env.DATABASE_URL || '',
  directUrl: process.env.DIRECT_URL || '',

  jwtSecret: process.env.JWT_SECRET || (process.env.NODE_ENV === 'test' ? 'test-jwt-secret-key' : ''),
  jwtExpiresInSeconds: parsePositiveInt(process.env.JWT_EXPIRES_IN, 28800),
  adminRecoveryKey: process.env.ADMIN_RECOVERY_KEY || '',
  passwordResetOtpTtlSeconds: parsePositiveInt(process.env.PASSWORD_RESET_OTP_TTL_SECONDS, 600),
  passwordResetCooldownSeconds: parsePositiveInt(process.env.PASSWORD_RESET_COOLDOWN_SECONDS, 60),
  passwordResetMaxAttempts: parsePositiveInt(process.env.PASSWORD_RESET_MAX_ATTEMPTS, 5),

  aiServiceUrl: (process.env.AI_SERVICE_URL || 'http://localhost:8000').replace(/\/+$/, ''),
  internalApiKey: process.env.INTERNAL_API_KEY || '',
  aiMockMode: process.env.AI_MOCK_MODE === 'true',

  whatsappToken: process.env.WHATSAPP_TOKEN || '',
  whatsappPhoneNumberId: process.env.WHATSAPP_PHONE_NUMBER_ID || '',
  whatsappVerifyToken: process.env.WHATSAPP_VERIFY_TOKEN || '',
  whatsappAppSecret: process.env.WHATSAPP_APP_SECRET || '',
  whatsappGraphVersion: process.env.WHATSAPP_GRAPH_VERSION || 'v21.0',

  wahaBaseUrl: (process.env.WAHA_BASE_URL || '').replace(/\/+$/, ''),
  wahaApiKey: process.env.WAHA_API_KEY || '',
  wahaSession: process.env.WAHA_SESSION || 'default',
  wahaWebhookSecret: process.env.WAHA_WEBHOOK_SECRET || '',
  wahaMinTypingMs: parseInt(process.env.WAHA_MIN_TYPING_MS || '1500', 10),
  wahaMaxTypingMs: parseInt(process.env.WAHA_MAX_TYPING_MS || '3800', 10),

  adminWhatsappNumber: process.env.ADMIN_WHATSAPP_NUMBER || '',
  corsOrigin: process.env.CORS_ORIGIN || 'http://localhost:5173',
};

/**
 * Validates required runtime secrets in non-test environments.
 */
function validateEnv() {
  if (env.nodeEnv === 'test') return;
  const missing = [];
  if (!env.jwtSecret) missing.push('JWT_SECRET');
  if (!env.databaseUrl) missing.push('DATABASE_URL');
  if (missing.length > 0) {
    throw new Error(`Missing required environment variables: ${missing.join(', ')}`);
  }
}

module.exports = { env, validateEnv };
