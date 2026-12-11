const { z } = require('zod');

const SATUAN_VALUES = ['pcs', 'pack', 'btl', 'kg', 'box', 'pasang', 'set', 'lainnya'];
const STATUS_VALUES = ['pending', 'approved', 'deleted'];
const RISK_VALUES = ['low', 'medium', 'high'];
const SORT_VALUES = ['newest', 'attention', 'value_desc'];

const uuidSchema = z.string().uuid('ID harus berupa UUID yang valid.');

const satuanSchema = z.preprocess(
  (val) => (typeof val === 'string' ? val.trim().toLowerCase() : val),
  z.enum(SATUAN_VALUES, {
    message: `Satuan harus salah satu dari: ${SATUAN_VALUES.join(', ')}.`,
  })
);

const itemBodySchema = z
  .object({
    order_id: uuidSchema.nullable().optional(),
    item_position: z
      .number({ message: 'Posisi item harus berupa angka.' })
      .int('Posisi item harus berupa bilangan bulat.')
      .min(1, 'Posisi item minimal 1.')
      .nullable()
      .optional(),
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
    brand_info: z
      .string()
      .trim()
      .max(120, 'Info merek/kategori maksimal 120 karakter.')
      .nullable()
      .optional(),
    jumlah: z
      .number({ message: 'Jumlah harus berupa angka.' })
      .int('Jumlah harus berupa bilangan bulat.')
      .min(1, 'Jumlah minimal 1.'),
    satuan: satuanSchema,
    estimasi_nilai: z
      .number({ message: 'Estimasi nilai harus berupa angka.' })
      .int('Estimasi nilai harus berupa bilangan bulat Rupiah tanpa desimal.')
      .min(0, 'Harus berupa angka dan tidak boleh negatif.'),
    declared_value: z
      .number({ message: 'Nilai deklarasi harus berupa angka.' })
      .min(0, 'Nilai deklarasi tidak boleh negatif.')
      .nullable()
      .optional(),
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
    original_message: z
      .string()
      .trim()
      .max(2000, 'Pesan asli maksimal 2000 karakter.')
      .nullable()
      .optional(),
    risk_level: z.enum(RISK_VALUES).nullable().optional(),
    risk_score: z.number().min(0).max(1).nullable().optional(),
    risk_reason: z.string().trim().max(1000).nullable().optional(),
    risk_model_version: z.string().trim().max(50).nullable().optional(),
    is_dangerous: z.boolean().optional(),
  })
  .strict();

const updateItemBodySchema = itemBodySchema
  .partial()
  .strict()
  .refine((obj) => Object.keys(obj).length > 0, {
    message: 'Minimal satu field harus diisi untuk memperbarui barang.',
  });

const listItemsQuerySchema = z.object({
  status: z.enum(STATUS_VALUES).optional(),
  risk: z.enum(RISK_VALUES).optional(),
  order_id: uuidSchema.optional(),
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
  satuanSchema,
  itemBodySchema,
  updateItemBodySchema,
  listItemsQuerySchema,
  approveItemBodySchema,
};
