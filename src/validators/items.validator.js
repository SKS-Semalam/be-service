const { z } = require('zod');

const SATUAN_VALUES = ['pcs', 'kg', 'box', 'pasang', 'lainnya'];
const STATUS_VALUES = ['pending', 'approved', 'deleted'];
const RISK_VALUES = ['low', 'medium', 'high'];
const SORT_VALUES = ['newest', 'attention', 'value_desc'];

const uuidSchema = z.string().uuid('ID harus berupa UUID yang valid.');

const itemBodySchema = z
  .object({
    nama_barang: z
      .string({ message: 'Nama barang wajib diisi.' })
      .trim()
      .min(2, 'Nama barang minimal 2 karakter.')
      .max(120, 'Nama barang maksimal 120 karakter.'),
    kategori: z
      .string({ message: 'Kategori wajib diisi.' })
      .trim()
      .min(2, 'Kategori minimal 2 karakter.')
      .max(60, 'Kategori maksimal 60 karakter.'),
    jumlah: z
      .number({ message: 'Jumlah harus berupa angka.' })
      .int('Jumlah harus berupa bilangan bulat.')
      .min(1, 'Jumlah minimal 1.'),
    satuan: z.enum(SATUAN_VALUES, {
      message: `Satuan harus salah satu dari: ${SATUAN_VALUES.join(', ')}.`,
    }),
    estimasi_nilai: z
      .number({ message: 'Estimasi nilai harus berupa angka.' })
      .int('Estimasi nilai harus berupa bilangan bulat Rupiah tanpa desimal.')
      .min(0, 'Harus berupa angka dan tidak boleh negatif.'),
    negara_tujuan: z
      .string()
      .trim()
      .regex(/^[A-Z]{2}$/, 'Kode negara tujuan harus 2 huruf kapital ISO 3166-1 alpha-2 (mis. KR, MY).')
      .nullable()
      .optional(),
    catatan_admin: z
      .string()
      .trim()
      .max(500, 'Catatan admin maksimal 500 karakter.')
      .nullable()
      .optional(),
  })
  .strict();

const listItemsQuerySchema = z.object({
  status: z.enum(STATUS_VALUES).optional(),
  risk: z.enum(RISK_VALUES).optional(),
  q: z.string().trim().max(120).optional(),
  sort: z.enum(SORT_VALUES).default('newest'),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

const approveItemBodySchema = z
  .object({
    confirm_high_risk: z.boolean().optional(),
  })
  .strict()
  .default({});

module.exports = {
  SATUAN_VALUES,
  STATUS_VALUES,
  RISK_VALUES,
  SORT_VALUES,
  uuidSchema,
  itemBodySchema,
  listItemsQuerySchema,
  approveItemBodySchema,
};
