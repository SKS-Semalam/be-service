const { z } = require('zod');

const SATUAN_VALUES = ['pcs', 'pack', 'btl', 'kg', 'box', 'pasang', 'set', 'lainnya'];
const STATUS_VALUES = ['pending', 'approved', 'deleted'];
const RISK_VALUES = ['low', 'medium', 'high'];
const SORT_VALUES = ['newest', 'attention', 'value_desc'];

const DEFAULT_ITEM_KATEGORI = 'Umum';
const DEFAULT_ITEM_JUMLAH = 0;
const DEFAULT_ITEM_SATUAN = 'pcs';
const DEFAULT_ITEM_ESTIMASI_NILAI = 0;

const uuidSchema = z.string().uuid('ID harus berupa UUID yang valid.');

function blankToUndefined(val) {
  if (val === null || val === undefined) return undefined;
  if (typeof val === 'string' && val.trim() === '') return undefined;
  return val;
}

const kategoriBaseSchema = z
  .string({ message: 'Kategori harus berupa teks.' })
  .trim()
  .min(2, 'Kategori minimal 2 karakter.')
  .max(60, 'Kategori maksimal 60 karakter.');

const jumlahBaseSchema = z
  .number({ message: 'Jumlah harus berupa angka.' })
  .int('Jumlah harus berupa bilangan bulat.')
  .min(0, 'Jumlah tidak boleh negatif.');

const estimasiNilaiBaseSchema = z
  .number({ message: 'Estimasi nilai harus berupa angka.' })
  .int('Estimasi nilai harus berupa bilangan bulat Rupiah tanpa desimal.')
  .min(0, 'Harus berupa angka dan tidak boleh negatif.');

const satuanSchema = z.preprocess(
  (val) => (typeof val === 'string' ? val.trim().toLowerCase() : val),
  z.enum(SATUAN_VALUES, {
    message: `Satuan harus salah satu dari: ${SATUAN_VALUES.join(', ')}.`,
  })
);

const sharedOptionalItemFields = {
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
  brand_info: z
    .string()
    .trim()
    .max(120, 'Info merek/kategori maksimal 120 karakter.')
    .nullable()
    .optional(),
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
};

const itemBodySchema = z
  .object({
    ...sharedOptionalItemFields,
    kategori: z.preprocess(blankToUndefined, kategoriBaseSchema.default(DEFAULT_ITEM_KATEGORI)),
    jumlah: z.preprocess(blankToUndefined, jumlahBaseSchema.default(DEFAULT_ITEM_JUMLAH)),
    satuan: z.preprocess(blankToUndefined, satuanSchema.default(DEFAULT_ITEM_SATUAN)),
    estimasi_nilai: z.preprocess(
      blankToUndefined,
      estimasiNilaiBaseSchema.default(DEFAULT_ITEM_ESTIMASI_NILAI)
    ),
  })
  .strict();

// Built without .default() wrappers so partial updates never overwrite existing DB values.
const updateItemBodySchema = z
  .object({
    ...sharedOptionalItemFields,
    kategori: kategoriBaseSchema,
    jumlah: jumlahBaseSchema,
    satuan: satuanSchema,
    estimasi_nilai: estimasiNilaiBaseSchema,
  })
  .partial()
  .strict()
  .refine((obj) => Object.values(obj).some((val) => val !== undefined), {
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
  DEFAULT_ITEM_KATEGORI,
  DEFAULT_ITEM_JUMLAH,
  DEFAULT_ITEM_SATUAN,
  DEFAULT_ITEM_ESTIMASI_NILAI,
  blankToUndefined,
  uuidSchema,
  satuanSchema,
  kategoriBaseSchema,
  jumlahBaseSchema,
  estimasiNilaiBaseSchema,
  itemBodySchema,
  updateItemBodySchema,
  listItemsQuerySchema,
  approveItemBodySchema,
};
