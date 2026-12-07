const { z } = require('zod');

const loginSchema = z
  .object({
    username: z
      .string({ message: 'Username wajib diisi.' })
      .trim()
      .min(3, 'Username minimal 3 karakter.')
      .max(50, 'Username maksimal 50 karakter.'),
    password: z
      .string({ message: 'Kata sandi wajib diisi.' })
      .min(1, 'Kata sandi tidak boleh kosong.'),
  })
  .strict();

module.exports = { loginSchema };
