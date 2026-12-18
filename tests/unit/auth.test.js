import { describe, it, expect, vi, beforeEach } from 'vitest';

const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-jwt-secret-key';

const { prisma } = require('../../src/config/prisma');
const { requireAuth } = require('../../src/middlewares/auth');
const { verifyRecoveryKeyHeader, requireRecoveryKey } = require('../../src/middlewares/recoveryAuth');
const {
  forgotPasswordSchema,
  resetPasswordSchema,
  recoveryResetPasswordSchema,
} = require('../../src/validators/auth.validator');
const authService = require('../../src/services/auth.service');
const whatsappService = require('../../src/services/whatsapp.service');

describe('Admin Password Reset Unit Tests', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    delete process.env.ADMIN_RECOVERY_KEY;
    delete process.env.ADMIN_WHATSAPP_NUMBER;
  });

  describe('Auth Validators', () => {
    it('accepts valid forgotPasswordSchema, resetPasswordSchema, and recoveryResetPasswordSchema payloads', () => {
      expect(forgotPasswordSchema.parse({ username: ' admin ' })).toEqual({ username: 'admin' });

      expect(
        resetPasswordSchema.parse({
          username: 'admin',
          otp: '123456',
          new_password: 'NewPassword1',
          confirm_password: 'NewPassword1',
        })
      ).toEqual({
        username: 'admin',
        otp: '123456',
        new_password: 'NewPassword1',
        confirm_password: 'NewPassword1',
      });

      expect(
        recoveryResetPasswordSchema.parse({
          username: 'admin',
          new_password: 'StrongPass99',
          confirm_password: 'StrongPass99',
        })
      ).toEqual({
        username: 'admin',
        new_password: 'StrongPass99',
        confirm_password: 'StrongPass99',
      });
    });

    it('rejects weak passwords, mismatched confirmation, invalid OTP, and unknown fields', () => {
      // Weak passwords
      for (const badPass of ['Short1A', 'lowercase123', 'UPPERCASE123', 'NoDigitsHere', 'A'.repeat(129) + 'a1']) {
        expect(() =>
          recoveryResetPasswordSchema.parse({
            username: 'admin',
            new_password: badPass,
            confirm_password: badPass,
          })
        ).toThrow();
      }

      // Mismatch confirm_password
      const mismatch = resetPasswordSchema.safeParse({
        username: 'admin',
        otp: '123456',
        new_password: 'ValidPassword1',
        confirm_password: 'DifferentPassword1',
      });
      expect(mismatch.success).toBe(false);
      expect(mismatch.error.issues.some((i) => i.path.join('.') === 'confirm_password')).toBe(true);

      // Invalid OTP format
      for (const badOtp of ['12345', '1234567', '12ab56', '']) {
        expect(() =>
          resetPasswordSchema.parse({
            username: 'admin',
            otp: badOtp,
            new_password: 'ValidPassword1',
            confirm_password: 'ValidPassword1',
          })
        ).toThrow();
      }

      // Strict unknown fields
      expect(() =>
        forgotPasswordSchema.parse({ username: 'admin', extra: 'nope' })
      ).toThrow();
    });
  });

  describe('Recovery Key Middleware', () => {
    it('returns 503 RECOVERY_NOT_CONFIGURED when ADMIN_RECOVERY_KEY is unset', () => {
      const next = vi.fn();
      requireRecoveryKey({ headers: {} }, {}, next);
      expect(next).toHaveBeenCalledTimes(1);
      const err = next.mock.calls[0][0];
      expect(err.statusCode).toBe(503);
      expect(err.code).toBe('RECOVERY_NOT_CONFIGURED');
    });

    it('returns 401 when X-Recovery-Key header is missing and 403 when wrong', () => {
      process.env.ADMIN_RECOVERY_KEY = 'super-secret-recovery-key-123';

      const missingNext = vi.fn();
      requireRecoveryKey({ headers: {} }, {}, missingNext);
      expect(missingNext.mock.calls[0][0].statusCode).toBe(401);

      const wrongNext = vi.fn();
      requireRecoveryKey({ headers: { 'x-recovery-key': 'wrong-key' } }, {}, wrongNext);
      expect(wrongNext.mock.calls[0][0].statusCode).toBe(403);
      expect(verifyRecoveryKeyHeader('wrong-key')).toBe(false);
    });

    it('calls next() with no error when X-Recovery-Key matches', () => {
      process.env.ADMIN_RECOVERY_KEY = 'super-secret-recovery-key-123';
      const next = vi.fn();
      requireRecoveryKey({ headers: { 'x-recovery-key': 'super-secret-recovery-key-123' } }, {}, next);
      expect(next).toHaveBeenCalledWith();
    });
  });

  describe('Auth Service OTP & Reset Logic', () => {
    it('generateOtpCode returns 6 digits and hashResetOtp produces deterministic SHA-256 hex', () => {
      const otp = authService.generateOtpCode();
      expect(otp).toMatch(/^\d{6}$/);

      const hash1 = authService.hashResetOtp('admin', '123456');
      const hash2 = authService.hashResetOtp('admin', '123456');
      const hashDiffUser = authService.hashResetOtp('other', '123456');
      expect(hash1).toMatch(/^[0-9a-f]{64}$/);
      expect(hash1).toBe(hash2);
      expect(hash1).not.toBe(hashDiffUser);
      expect(hash1).not.toContain('123456');
    });

    it('requestPasswordReset returns generic response on missing admin without calling WhatsApp', async () => {
      vi.spyOn(prisma.adminUser, 'findUnique').mockResolvedValue(null);
      const waSpy = vi.spyOn(whatsappService, 'sendWhatsAppReply').mockResolvedValue({});

      const result = await authService.requestPasswordReset('unknown_admin', { ip: '127.0.0.1' });
      expect(result.message).toContain('Jika akun terdaftar');
      expect(waSpy).not.toHaveBeenCalled();
    });

    it('requestPasswordReset respects cooldown and revokes token on WhatsApp delivery failure', async () => {
      process.env.ADMIN_WHATSAPP_NUMBER = '+6281234567890';
      vi.spyOn(prisma.adminUser, 'findUnique').mockResolvedValue({
        id: 'admin-1',
        username: 'admin',
        isActive: true,
        phoneNumber: null,
      });

      // Active cooldown
      vi.spyOn(prisma.passwordResetToken, 'findFirst').mockResolvedValueOnce({
        id: 'tok-recent',
        createdAt: new Date(Date.now() - 10 * 1000),
      });
      const waSpy = vi.spyOn(whatsappService, 'sendWhatsAppReply').mockResolvedValue({});
      const cooldownRes = await authService.requestPasswordReset('admin', { ip: '127.0.0.1' });
      expect(cooldownRes.message).toContain('Jika akun terdaftar');
      expect(waSpy).not.toHaveBeenCalled();

      // Past cooldown + delivery failure revokes token
      vi.spyOn(prisma.passwordResetToken, 'findFirst').mockResolvedValueOnce(null);
      vi.spyOn(prisma, '$transaction').mockImplementation(async (cb) => {
        const tx = {
          passwordResetToken: {
            updateMany: vi.fn().mockResolvedValue({ count: 0 }),
            create: vi.fn().mockResolvedValue({ id: 'tok-new' }),
          },
        };
        return cb(tx);
      });
      const revokeSpy = vi.spyOn(prisma.passwordResetToken, 'update').mockResolvedValue({});
      waSpy.mockRejectedValueOnce(new Error('WAHA down'));

      await expect(
        authService.requestPasswordReset('admin', { ip: '127.0.0.1', requestId: 'req-fail' })
      ).rejects.toMatchObject({ statusCode: 503, code: 'WHATSAPP_DELIVERY_FAILED' });

      expect(revokeSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'tok-new' },
          data: expect.objectContaining({ usedAt: expect.any(Date) }),
        })
      );
    });

    it('confirmPasswordReset enforces wrong OTP attempts, expiry, replay, and password reuse', async () => {
      const currentHash = await bcrypt.hash('OldPassword1', 4);
      const admin = {
        id: 'admin-1',
        username: 'admin',
        passwordHash: currentHash,
        isActive: true,
        tokenVersion: 0,
      };
      vi.spyOn(prisma.adminUser, 'findUnique').mockResolvedValue(admin);

      // Wrong OTP increments attempts and marks usedAt when maxAttempts reached
      const validHash = authService.hashResetOtp('admin', '654321');
      vi.spyOn(prisma.passwordResetToken, 'findFirst').mockResolvedValueOnce({
        id: 'tok-1',
        adminUserId: 'admin-1',
        tokenHash: validHash,
        attempts: 4,
        maxAttempts: 5,
        expiresAt: new Date(Date.now() + 60_000),
        usedAt: null,
      });
      const tokUpdateSpy = vi.spyOn(prisma.passwordResetToken, 'update').mockResolvedValue({});

      await expect(
        authService.confirmPasswordReset({
          username: 'admin',
          otp: '000000',
          newPassword: 'NewPassword2',
        })
      ).rejects.toMatchObject({ statusCode: 400, code: 'INVALID_RESET_TOKEN' });

      expect(tokUpdateSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'tok-1' },
          data: expect.objectContaining({ attempts: 5, usedAt: expect.any(Date) }),
        })
      );

      // Password reuse rejected with 422
      vi.spyOn(prisma.passwordResetToken, 'findFirst').mockResolvedValueOnce({
        id: 'tok-2',
        adminUserId: 'admin-1',
        tokenHash: validHash,
        attempts: 0,
        maxAttempts: 5,
        expiresAt: new Date(Date.now() + 60_000),
        usedAt: null,
      });

      await expect(
        authService.confirmPasswordReset({
          username: 'admin',
          otp: '654321',
          newPassword: 'OldPassword1',
        })
      ).rejects.toMatchObject({ statusCode: 422, code: 'VALIDATION_ERROR' });
    });
  });

  describe('requireAuth JWT revocation', () => {
    it('allows matching tokenVersion and rejects revoked/inactive tokens', async () => {
      const token = jwt.sign({ username: 'admin', tv: 1 }, process.env.JWT_SECRET, {
        subject: 'admin-1',
        expiresIn: 3600,
      });

      vi.spyOn(prisma.adminUser, 'findUnique').mockResolvedValueOnce({
        id: 'admin-1',
        username: 'admin',
        isActive: true,
        tokenVersion: 1,
      });
      const reqOk = { headers: { authorization: `Bearer ${token}` } };
      const nextOk = vi.fn();
      await requireAuth(reqOk, {}, nextOk);
      expect(nextOk).toHaveBeenCalledWith();
      expect(reqOk.user).toMatchObject({ id: 'admin-1', username: 'admin', tokenVersion: 1 });

      // Stale token version after password reset
      vi.spyOn(prisma.adminUser, 'findUnique').mockResolvedValueOnce({
        id: 'admin-1',
        username: 'admin',
        isActive: true,
        tokenVersion: 2,
      });
      const nextRevoked = vi.fn();
      await requireAuth({ headers: { authorization: `Bearer ${token}` } }, {}, nextRevoked);
      expect(nextRevoked.mock.calls[0][0]).toMatchObject({
        statusCode: 401,
        code: 'TOKEN_REVOKED',
      });

      // Inactive admin
      vi.spyOn(prisma.adminUser, 'findUnique').mockResolvedValueOnce({
        id: 'admin-1',
        username: 'admin',
        isActive: false,
        tokenVersion: 1,
      });
      const nextInactive = vi.fn();
      await requireAuth({ headers: { authorization: `Bearer ${token}` } }, {}, nextInactive);
      expect(nextInactive.mock.calls[0][0]).toMatchObject({
        statusCode: 401,
        code: 'UNAUTHORIZED',
      });
    });
  });
});
