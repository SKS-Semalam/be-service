const { z } = require('zod');
const { toE164 } = require('../utils/phone');

const usernameField = z
  .string({ message: 'Username wajib diisi.' })
  .trim()
  .min(3, 'Username minimal 3 karakter.')
  .max(50, 'Username maksimal 50 karakter.');

const newPasswordSchema = z
  .string({ message: 'Kata sandi baru wajib diisi.' })
  .min(8, 'Kata sandi baru minimal 8 karakter.')
  .max(128, 'Kata sandi baru maksimal 128 karakter.')
  .regex(/[A-Z]/, 'Kata sandi baru harus mengandung minimal 1 huruf besar.')
  .regex(/[a-z]/, 'Kata sandi baru harus mengandung minimal 1 huruf kecil.')
  .regex(/[0-9]/, 'Kata sandi baru harus mengandung minimal 1 angka.');

const profilePhoneSchema = z.union([z.string(), z.null()]).transform((val, ctx) => {
  if (val === null) return null;
  const trimmed = val.trim();
  if (!trimmed) return null;
  try {
    return toE164(trimmed);
  } catch {
    ctx.addIssue({
      code: 'custom',
      message:
        'Format nomor WhatsApp tidak valid (gunakan format internasional E.164, mis. +6281234567890).',
    });
    return z.NEVER;
  }
});

function ensureConfirmPasswordMatches(data, ctx) {
  if (data.new_password !== data.confirm_password) {
    ctx.addIssue({
      code: 'custom',
      path: ['confirm_password'],
      message: 'Konfirmasi kata sandi tidak cocok dengan kata sandi baru.',
    });
  }
}

const loginSchema = z
  .object({
    username: usernameField,
    password: z
      .string({ message: 'Kata sandi wajib diisi.' })
      .min(1, 'Kata sandi tidak boleh kosong.'),
  })
  .strict();

const forgotPasswordSchema = z
  .object({
    username: usernameField,
  })
  .strict();

const resetPasswordSchema = z
  .object({
    username: usernameField,
    otp: z
      .string({ message: 'Kode OTP wajib diisi.' })
      .trim()
      .regex(/^\d{6}$/, 'Kode OTP harus berupa 6 digit angka.'),
    new_password: newPasswordSchema,
    confirm_password: z
      .string({ message: 'Konfirmasi kata sandi wajib diisi.' })
      .min(1, 'Konfirmasi kata sandi wajib diisi.'),
  })
  .strict()
  .superRefine(ensureConfirmPasswordMatches);

const recoveryResetPasswordSchema = z
  .object({
    username: usernameField,
    new_password: newPasswordSchema,
    confirm_password: z
      .string({ message: 'Konfirmasi kata sandi wajib diisi.' })
      .min(1, 'Konfirmasi kata sandi wajib diisi.'),
  })
  .strict()
  .superRefine(ensureConfirmPasswordMatches);

const updateProfileSchema = z
  .object({
    username: usernameField
      .regex(
        /^[a-zA-Z0-9._-]+$/,
        'Username hanya boleh mengandung huruf, angka, titik, garis bawah, atau tanda hubung.'
      )
      .optional(),
    phone_number: profilePhoneSchema.optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.username === undefined && data.phone_number === undefined) {
      ctx.addIssue({
        code: 'custom',
        path: [],
        message: 'Minimal satu field profil (username atau phone_number) harus diisi.',
      });
    }
  });

const changePasswordSchema = z
  .object({
    current_password: z
      .string({ message: 'Kata sandi saat ini wajib diisi.' })
      .min(1, 'Kata sandi saat ini tidak boleh kosong.'),
    new_password: newPasswordSchema,
    confirm_password: z
      .string({ message: 'Konfirmasi kata sandi wajib diisi.' })
      .min(1, 'Konfirmasi kata sandi wajib diisi.'),
  })
  .strict()
  .superRefine(ensureConfirmPasswordMatches);

module.exports = {
  loginSchema,
  newPasswordSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
  recoveryResetPasswordSchema,
  updateProfileSchema,
  changePasswordSchema,
};
