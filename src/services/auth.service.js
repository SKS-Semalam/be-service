const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { prisma } = require('../config/prisma');
const { env } = require('../config/env');
const { toE164, maskPhone } = require('../utils/phone');
const whatsappService = require('./whatsapp.service');
const {
  InvalidCredentialsError,
  UnauthorizedError,
  BadRequestError,
  NotFoundError,
  ConflictError,
  ValidationError,
  UpstreamError,
} = require('../utils/errors');

// Constant-time mitigation hash when username does not exist or is inactive
const DUMMY_PASSWORD_HASH = '$2a$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy';
const BCRYPT_SALT_ROUNDS = 12;
const GENERIC_FORGOT_MESSAGE =
  'Jika akun terdaftar, aktif, dan memiliki nomor WhatsApp pemulihan, kode OTP telah dikirim.';
const GENERIC_INVALID_OTP_MESSAGE =
  'Kode OTP tidak valid, sudah kedaluwarsa, atau melebihi batas percobaan.';

/**
 * Generates a cryptographically secure 6-digit OTP string.
 *
 * @returns {string}
 */
function generateOtpCode() {
  return crypto.randomInt(0, 1000000).toString().padStart(6, '0');
}

/**
 * Hashes a reset OTP using keyed SHA-256 so plaintext OTPs are never persisted.
 *
 * @param {string} username
 * @param {string} otp
 * @returns {string}
 */
function hashResetOtp(username, otp) {
  const secret = process.env.JWT_SECRET || env.jwtSecret || '';
  return crypto.createHash('sha256').update(`${username}:${otp}:${secret}`).digest('hex');
}

/**
 * Timing-safe hex digest comparison.
 *
 * @param {string} a
 * @param {string} b
 * @returns {boolean}
 */
function safeEqualHex(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) {
    return false;
  }
  return crypto.timingSafeEqual(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8'));
}

function resolveAdminRecoveryPhone(admin) {
  const rawPhone = admin.phoneNumber || process.env.ADMIN_WHATSAPP_NUMBER || env.adminWhatsappNumber;
  if (!rawPhone) return null;
  try {
    return toE164(rawPhone);
  } catch {
    return null;
  }
}

async function ensureNotReusedPassword(newPassword, currentPasswordHash) {
  const isSame = await bcrypt.compare(newPassword, currentPasswordHash);
  if (isSame) {
    throw new ValidationError('Kata sandi baru tidak boleh sama dengan kata sandi sebelumnya.', [
      {
        field: 'new_password',
        message: 'Kata sandi baru tidak boleh sama dengan kata sandi sebelumnya.',
      },
    ]);
  }
}

function signAdminAccessToken(admin) {
  return jwt.sign(
    {
      username: admin.username,
      tv: admin.tokenVersion ?? 0,
    },
    env.jwtSecret,
    {
      subject: admin.id,
      expiresIn: env.jwtExpiresInSeconds,
    }
  );
}

function formatAdminProfile(admin) {
  return {
    id: admin.id,
    username: admin.username,
    phone_number: admin.phoneNumber ?? null,
    last_login_at: admin.lastLoginAt ? admin.lastLoginAt.toISOString() : null,
    password_changed_at: admin.passwordChangedAt ? admin.passwordChangedAt.toISOString() : null,
    created_at: admin.createdAt.toISOString(),
    updated_at: admin.updatedAt.toISOString(),
  };
}

/**
 * Authenticates an admin user and issues a signed JWT bound to tokenVersion.
 *
 * @param {string} username
 * @param {string} password
 */
async function loginAdmin(username, password) {
  const admin = await prisma.adminUser.findUnique({
    where: { username },
  });

  if (!admin || !admin.isActive) {
    await bcrypt.compare(password, DUMMY_PASSWORD_HASH);
    throw new InvalidCredentialsError();
  }

  const isMatch = await bcrypt.compare(password, admin.passwordHash);
  if (!isMatch) {
    throw new InvalidCredentialsError();
  }

  await prisma.adminUser.update({
    where: { id: admin.id },
    data: { lastLoginAt: new Date() },
  });

  const accessToken = signAdminAccessToken(admin);

  return {
    access_token: accessToken,
    token_type: 'Bearer',
    expires_in: env.jwtExpiresInSeconds,
    user: {
      id: admin.id,
      username: admin.username,
      phone_number: admin.phoneNumber ?? null,
    },
  };
}

/**
 * Requests a 6-digit WhatsApp OTP for resetting the admin password (anti-enumeration).
 *
 * @param {string} username
 * @param {{ ip?: string, requestId?: string }} [options]
 */
async function requestPasswordReset(username, options = {}) {
  const admin = await prisma.adminUser.findUnique({
    where: { username },
    select: {
      id: true,
      username: true,
      phoneNumber: true,
      isActive: true,
    },
  });

  if (!admin || !admin.isActive) {
    return { message: GENERIC_FORGOT_MESSAGE };
  }

  const targetPhone = resolveAdminRecoveryPhone(admin);
  if (!targetPhone) {
    console.warn(`[${options.requestId || 'auth'}] Admin recovery phone not configured; skipping OTP send.`);
    return { message: GENERIC_FORGOT_MESSAGE };
  }

  const latestToken = await prisma.passwordResetToken.findFirst({
    where: { adminUserId: admin.id },
    orderBy: { createdAt: 'desc' },
    select: { id: true, createdAt: true },
  });

  const cooldownMs = env.passwordResetCooldownSeconds * 1000;
  if (latestToken && Date.now() - latestToken.createdAt.getTime() < cooldownMs) {
    return { message: GENERIC_FORGOT_MESSAGE };
  }

  const otp = generateOtpCode();
  const tokenHash = hashResetOtp(admin.username, otp);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + env.passwordResetOtpTtlSeconds * 1000);
  const ttlMinutes = Math.max(1, Math.round(env.passwordResetOtpTtlSeconds / 60));

  const createdToken = await prisma.$transaction(async (tx) => {
    await tx.passwordResetToken.updateMany({
      where: { adminUserId: admin.id, usedAt: null },
      data: { usedAt: now },
    });

    return tx.passwordResetToken.create({
      data: {
        adminUserId: admin.id,
        tokenHash,
        attempts: 0,
        maxAttempts: env.passwordResetMaxAttempts,
        expiresAt,
        requestedIp: options.ip || null,
      },
    });
  });

  const otpMessage =
    `[GO Saudagar] Kode OTP reset kata sandi admin (${admin.username}): ${otp}. ` +
    `Berlaku ${ttlMinutes} menit. Jangan bagikan kode ini kepada siapa pun.`;

  try {
    await whatsappService.sendWhatsAppReply(targetPhone, otpMessage, options.requestId);
  } catch (err) {
    try {
      await prisma.passwordResetToken.update({
        where: { id: createdToken.id },
        data: { usedAt: new Date() },
      });
    } catch {
      // Best-effort token revocation on delivery error
    }
    console.error(
      `[${options.requestId || 'auth'}] Failed sending OTP via WhatsApp to ${maskPhone(targetPhone)}:`,
      err.message
    );
    throw new UpstreamError(
      'Gagal mengirim kode OTP ke WhatsApp. Silakan coba lagi nanti.',
      'WHATSAPP_DELIVERY_FAILED',
      503
    );
  }

  return { message: GENERIC_FORGOT_MESSAGE };
}

/**
 * Verifies the 6-digit OTP, updates the password hash, and revokes all prior JWT sessions.
 *
 * @param {{ username: string, otp: string, newPassword: string }} params
 */
async function confirmPasswordReset({ username, otp, newPassword }) {
  const admin = await prisma.adminUser.findUnique({
    where: { username },
    select: {
      id: true,
      username: true,
      passwordHash: true,
      isActive: true,
    },
  });

  if (!admin || !admin.isActive) {
    throw new BadRequestError(GENERIC_INVALID_OTP_MESSAGE, 'INVALID_RESET_TOKEN');
  }

  const tokenRecord = await prisma.passwordResetToken.findFirst({
    where: {
      adminUserId: admin.id,
      usedAt: null,
    },
    orderBy: { createdAt: 'desc' },
  });

  if (!tokenRecord) {
    throw new BadRequestError(GENERIC_INVALID_OTP_MESSAGE, 'INVALID_RESET_TOKEN');
  }

  const now = new Date();
  if (tokenRecord.expiresAt.getTime() <= now.getTime() || tokenRecord.attempts >= tokenRecord.maxAttempts) {
    await prisma.passwordResetToken.update({
      where: { id: tokenRecord.id },
      data: { usedAt: now },
    });
    throw new BadRequestError(GENERIC_INVALID_OTP_MESSAGE, 'INVALID_RESET_TOKEN');
  }

  const expectedHash = hashResetOtp(admin.username, otp);
  if (!safeEqualHex(expectedHash, tokenRecord.tokenHash)) {
    const nextAttempts = tokenRecord.attempts + 1;
    await prisma.passwordResetToken.update({
      where: { id: tokenRecord.id },
      data: {
        attempts: nextAttempts,
        ...(nextAttempts >= tokenRecord.maxAttempts ? { usedAt: now } : {}),
      },
    });
    throw new BadRequestError(GENERIC_INVALID_OTP_MESSAGE, 'INVALID_RESET_TOKEN');
  }

  await ensureNotReusedPassword(newPassword, admin.passwordHash);

  const newPasswordHash = await bcrypt.hash(newPassword, BCRYPT_SALT_ROUNDS);

  const updatedAdmin = await prisma.$transaction(async (tx) => {
    const consumed = await tx.passwordResetToken.updateMany({
      where: { id: tokenRecord.id, usedAt: null },
      data: { usedAt: now },
    });

    if (!consumed || consumed.count !== 1) {
      throw new BadRequestError(GENERIC_INVALID_OTP_MESSAGE, 'INVALID_RESET_TOKEN');
    }

    return tx.adminUser.update({
      where: { id: admin.id },
      data: {
        passwordHash: newPasswordHash,
        tokenVersion: { increment: 1 },
        passwordChangedAt: now,
      },
      select: {
        id: true,
        username: true,
        passwordChangedAt: true,
      },
    });
  });

  return {
    message: 'Kata sandi berhasil direset. Semua sesi lama telah dicabut, silakan masuk dengan kata sandi baru.',
    password_changed_at: updatedAdmin.passwordChangedAt.toISOString(),
  };
}

/**
 * Resets an admin password via emergency X-Recovery-Key and revokes all prior JWTs and pending OTPs.
 *
 * @param {{ username: string, newPassword: string }} params
 */
async function recoveryResetPassword({ username, newPassword }) {
  const admin = await prisma.adminUser.findUnique({
    where: { username },
    select: {
      id: true,
      username: true,
      passwordHash: true,
      isActive: true,
    },
  });

  if (!admin || !admin.isActive) {
    throw new NotFoundError('Akun admin tidak ditemukan atau tidak aktif.');
  }

  await ensureNotReusedPassword(newPassword, admin.passwordHash);

  const newPasswordHash = await bcrypt.hash(newPassword, BCRYPT_SALT_ROUNDS);
  const now = new Date();

  const updatedAdmin = await prisma.$transaction(async (tx) => {
    await tx.passwordResetToken.updateMany({
      where: { adminUserId: admin.id, usedAt: null },
      data: { usedAt: now },
    });

    return tx.adminUser.update({
      where: { id: admin.id },
      data: {
        passwordHash: newPasswordHash,
        tokenVersion: { increment: 1 },
        passwordChangedAt: now,
      },
      select: {
        id: true,
        username: true,
        passwordChangedAt: true,
      },
    });
  });

  return {
    user: {
      id: updatedAdmin.id,
      username: updatedAdmin.username,
    },
    message: 'Kata sandi admin berhasil direset melalui kunci pemulihan. Semua sesi lama telah dicabut.',
    password_changed_at: updatedAdmin.passwordChangedAt.toISOString(),
  };
}

/**
 * Fetches the authenticated admin's safe profile fields.
 *
 * @param {string} adminId
 */
async function getAdminProfile(adminId) {
  const admin = await prisma.adminUser.findUnique({
    where: { id: adminId },
    select: {
      id: true,
      username: true,
      phoneNumber: true,
      isActive: true,
      lastLoginAt: true,
      passwordChangedAt: true,
      createdAt: true,
      updatedAt: true,
    },
  });

  if (!admin || !admin.isActive) {
    throw new NotFoundError('Akun admin tidak ditemukan atau tidak aktif.');
  }

  return formatAdminProfile(admin);
}

/**
 * Partially updates the authenticated admin's username and/or phoneNumber.
 *
 * @param {string} adminId
 * @param {{ username?: string, phoneNumber?: string | null }} payload
 */
async function updateAdminProfile(adminId, { username, phoneNumber }) {
  const data = {};
  if (username !== undefined) data.username = username;
  if (phoneNumber !== undefined) data.phoneNumber = phoneNumber;

  try {
    const updated = await prisma.adminUser.update({
      where: { id: adminId },
      data,
      select: {
        id: true,
        username: true,
        phoneNumber: true,
        lastLoginAt: true,
        passwordChangedAt: true,
        createdAt: true,
        updatedAt: true,
      },
    });
    return formatAdminProfile(updated);
  } catch (err) {
    if (err && err.code === 'P2002') {
      throw new ConflictError('Username sudah digunakan oleh akun lain.', 'CONFLICT');
    }
    if (err && err.code === 'P2025') {
      throw new NotFoundError('Akun admin tidak ditemukan.');
    }
    throw err;
  }
}

/**
 * Changes the authenticated admin's password, revokes prior JWTs & pending OTPs,
 * and issues a fresh access_token for the active session.
 *
 * @param {string} adminId
 * @param {{ currentPassword: string, newPassword: string }} params
 */
async function changeAdminPassword(adminId, { currentPassword, newPassword }) {
  const admin = await prisma.adminUser.findUnique({
    where: { id: adminId },
    select: {
      id: true,
      username: true,
      passwordHash: true,
      isActive: true,
    },
  });

  if (!admin || !admin.isActive) {
    throw new UnauthorizedError('Akun admin tidak ditemukan atau tidak aktif.');
  }

  const isCurrentMatch = await bcrypt.compare(currentPassword, admin.passwordHash);
  if (!isCurrentMatch) {
    throw new InvalidCredentialsError('Kata sandi saat ini salah.');
  }

  await ensureNotReusedPassword(newPassword, admin.passwordHash);

  const newPasswordHash = await bcrypt.hash(newPassword, BCRYPT_SALT_ROUNDS);
  const now = new Date();

  const updatedAdmin = await prisma.$transaction(async (tx) => {
    await tx.passwordResetToken.updateMany({
      where: { adminUserId: admin.id, usedAt: null },
      data: { usedAt: now },
    });

    return tx.adminUser.update({
      where: { id: admin.id },
      data: {
        passwordHash: newPasswordHash,
        tokenVersion: { increment: 1 },
        passwordChangedAt: now,
      },
      select: {
        id: true,
        username: true,
        tokenVersion: true,
        passwordChangedAt: true,
      },
    });
  });

  const accessToken = signAdminAccessToken(updatedAdmin);

  return {
    message: 'Kata sandi berhasil diperbarui. Semua sesi di perangkat lain telah dicabut.',
    password_changed_at: updatedAdmin.passwordChangedAt.toISOString(),
    access_token: accessToken,
    token_type: 'Bearer',
    expires_in: env.jwtExpiresInSeconds,
  };
}

module.exports = {
  loginAdmin,
  requestPasswordReset,
  confirmPasswordReset,
  recoveryResetPassword,
  getAdminProfile,
  updateAdminProfile,
  changeAdminPassword,
  generateOtpCode,
  hashResetOtp,
};
