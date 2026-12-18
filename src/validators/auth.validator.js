const { z } = require('zod');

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
  .superRefine((data, ctx) => {
    if (data.new_password !== data.confirm_password) {
      ctx.addIssue({
        code: 'custom',
        path: ['confirm_password'],
        message: 'Konfirmasi kata sandi tidak cocok dengan kata sandi baru.',
      });
    }
  });

const recoveryResetPasswordSchema = z
  .object({
    username: usernameField,
    new_password: newPasswordSchema,
    confirm_password: z
      .string({ message: 'Konfirmasi kata sandi wajib diisi.' })
      .min(1, 'Konfirmasi kata sandi wajib diisi.'),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.new_password !== data.confirm_password) {
      ctx.addIssue({
        code: 'custom',
        path: ['confirm_password'],
        message: 'Konfirmasi kata sandi tidak cocok dengan kata sandi baru.',
      });
    }
  });

module.exports = {
  loginSchema,
  newPasswordSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
  recoveryResetPasswordSchema,
};
