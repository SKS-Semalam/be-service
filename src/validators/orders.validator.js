const { z } = require('zod');
const {
  RISK_VALUES,
  DEFAULT_ITEM_KATEGORI,
  DEFAULT_ITEM_JUMLAH,
  DEFAULT_ITEM_SATUAN,
  DEFAULT_ITEM_ESTIMASI_NILAI,
  blankToUndefined,
  kategoriBaseSchema,
  jumlahBaseSchema,
  estimasiNilaiBaseSchema,
  satuanSchema,
  uuidSchema,
} = require('./items.validator');

const ECOMMERCE_TYPES = ['A', 'B', 'C', 'Z'];
const ORDER_STATUSES = ['open', 'closed'];
const CURRENCY_CODES = ['IDR', 'USD', 'KRW'];
const CHAT_DIRECTIONS = ['in', 'out'];
const CHAT_SENDER_ROLES = ['customer', 'bot', 'admin'];
const CHAT_MESSAGE_TYPES = ['text', 'image', 'document', 'other'];

const optionalTrimmedString = (max) =>
  z.preprocess(
    (val) => (typeof val === 'string' && val.trim() === '' ? null : val),
    z.string().trim().max(max).nullable().optional()
  );

const emptyToUndefined = (schema) =>
  z.preprocess(
    (val) => (typeof val === 'string' && val.trim() === '' ? undefined : val),
    schema
  );

const emptyToNull = (schema) =>
  z.preprocess(
    (val) => (typeof val === 'string' && val.trim() === '' ? null : val),
    schema
  );

const uppercaseEnum = (values, message) =>
  z.preprocess(
    (val) => (typeof val === 'string' ? val.trim().toUpperCase() : val),
    z.enum(values, message ? { message } : undefined)
  );

const orderChatMessageInputSchema = z
  .object({
    direction: z.enum(CHAT_DIRECTIONS).default('in'),
    sender_role: z.enum(CHAT_SENDER_ROLES).optional(),
    message_type: z.enum(CHAT_MESSAGE_TYPES).default('text'),
    text: z
      .string({ message: 'Teks pesan chat wajib diisi.' })
      .trim()
      .min(1, 'Teks pesan chat tidak boleh kosong.')
      .max(10000, 'Teks pesan chat maksimal 10000 karakter.'),
    wamid: optionalTrimmedString(255),
    intent: optionalTrimmedString(20),
    metadata: z.record(z.string(), z.unknown()).default({}),
    sent_at: emptyToNull(
      z
        .string()
        .trim()
        .refine((val) => !Number.isNaN(Date.parse(val)), 'Format sent_at harus berupa timestamp ISO yang valid.')
        .nullable()
        .optional()
    ),
  })
  .strict();

const orderItemInputSchema = z
  .object({
    item_position: z.number().int().min(1).nullable().optional(),
    nama_barang: z
      .string({ message: 'Nama barang wajib diisi.' })
      .trim()
      .min(2, 'Nama barang minimal 2 karakter.')
      .max(120, 'Nama barang maksimal 120 karakter.'),
    kategori: z.preprocess(blankToUndefined, kategoriBaseSchema.default(DEFAULT_ITEM_KATEGORI)),
    brand_info: optionalTrimmedString(120),
    jumlah: z.preprocess(blankToUndefined, jumlahBaseSchema.default(DEFAULT_ITEM_JUMLAH)),
    satuan: z.preprocess(blankToUndefined, satuanSchema.default(DEFAULT_ITEM_SATUAN)),
    estimasi_nilai: z.preprocess(
      blankToUndefined,
      estimasiNilaiBaseSchema.default(DEFAULT_ITEM_ESTIMASI_NILAI)
    ),
    declared_value: z
      .number({ message: 'Nilai deklarasi harus berupa angka.' })
      .min(0, 'Nilai deklarasi tidak boleh negatif.')
      .nullable()
      .optional(),
    negara_tujuan: z
      .string()
      .trim()
      .regex(/^[A-Z]{2}$/, 'Kode negara tujuan harus 2 huruf kapital ISO 3166-1 alpha-2.')
      .nullable()
      .optional(),
    catatan_admin: optionalTrimmedString(500),
    original_message: optionalTrimmedString(2000),
    risk_level: z.enum(RISK_VALUES).nullable().optional(),
    risk_score: z.number().min(0).max(1).nullable().optional(),
    risk_reason: optionalTrimmedString(1000),
    risk_model_version: optionalTrimmedString(50),
    is_dangerous: z.boolean().optional(),
  })
  .strict();

const orderMetadataFields = {
  external_session_id: optionalTrimmedString(120),
  customer_phone: optionalTrimmedString(25),
  idempotency_key: optionalTrimmedString(128),
  status: emptyToUndefined(z.enum(ORDER_STATUSES).optional()),
  package_ref: optionalTrimmedString(50),
  hawb: optionalTrimmedString(64),
  gross_weight_kg: emptyToNull(
    z
      .number({ message: 'Berat kotor harus berupa angka.' })
      .min(0, 'Berat kotor tidak boleh negatif.')
      .nullable()
      .optional()
  ),
  currency: emptyToUndefined(uppercaseEnum(CURRENCY_CODES).optional()),
  item_summary: optionalTrimmedString(5000),
  shipper_name: optionalTrimmedString(120),
  shipper_address: optionalTrimmedString(1000),
  shipper_phone: optionalTrimmedString(30),
  consignee_name: optionalTrimmedString(120),
  consignee_address: optionalTrimmedString(1000),
  consignee_phone: optionalTrimmedString(30),
  consignee_postal_code: optionalTrimmedString(20),
  consignee_korean_name: optionalTrimmedString(120),
  consignee_korean_address: optionalTrimmedString(1000),
  pccc: emptyToNull(
    z.preprocess(
      (val) => (typeof val === 'string' ? val.trim().toUpperCase() : val),
      z.string().trim().max(20).nullable().optional()
    )
  ),
  ecommerce_type: emptyToNull(uppercaseEnum(ECOMMERCE_TYPES).nullable().optional()),
  forwarder_code: optionalTrimmedString(40),
  account_code: optionalTrimmedString(40),
  product_url: optionalTrimmedString(2000),
  overseas_seller_code: optionalTrimmedString(40),
  overseas_seller_name: optionalTrimmedString(120),
  purchasing_agent_code: optionalTrimmedString(40),
  purchasing_agent_name: optionalTrimmedString(120),
  marketplace_code: optionalTrimmedString(40),
  marketplace_name: optionalTrimmedString(120),
  external_order_number: optionalTrimmedString(64),
  notes: optionalTrimmedString(5000),
  raw_whatsapp_message: optionalTrimmedString(10000),
  chat_messages: z.array(orderChatMessageInputSchema).max(50).optional(),
};

const createOrderBodySchema = z
  .object({
    ...orderMetadataFields,
    items: z
      .array(orderItemInputSchema)
      .max(100, 'Maksimal 100 item per permintaan order.')
      .default([]),
  })
  .strict();

const { idempotency_key: _immutableIdempotencyKey, ...updatableOrderMetadataFields } =
  orderMetadataFields;

const updateOrderBodySchema = z
  .object(updatableOrderMetadataFields)
  .strict()
  .refine((obj) => Object.values(obj).some((val) => val !== undefined), {
    message: 'Minimal satu field harus diisi untuk memperbarui order.',
  });

const addOrderItemsBodySchema = z.union([
  z
    .object({
      items: z
        .array(orderItemInputSchema)
        .min(1, 'Minimal satu item harus dikirim.')
        .max(100, 'Maksimal 100 item per permintaan.'),
      raw_whatsapp_message: optionalTrimmedString(10000),
      chat_messages: z.array(orderChatMessageInputSchema).max(50).optional(),
    })
    .strict(),
  orderItemInputSchema,
]);

const addOrderMessagesBodySchema = z.union([
  z
    .object({
      raw_whatsapp_message: optionalTrimmedString(10000),
      chat_messages: z.array(orderChatMessageInputSchema).max(50).optional(),
    })
    .strict()
    .refine(
      (obj) =>
        Boolean(obj.raw_whatsapp_message) ||
        (Array.isArray(obj.chat_messages) && obj.chat_messages.length > 0),
      {
        message: 'Minimal raw_whatsapp_message atau chat_messages harus diisi.',
      }
    ),
  orderChatMessageInputSchema,
]);

const listOrdersQuerySchema = z.object({
  status: z.enum(ORDER_STATUSES).optional(),
  external_session_id: z.string().trim().max(120).optional(),
  q: z.string().trim().max(120).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

module.exports = {
  ECOMMERCE_TYPES,
  ORDER_STATUSES,
  CURRENCY_CODES,
  CHAT_DIRECTIONS,
  CHAT_SENDER_ROLES,
  CHAT_MESSAGE_TYPES,
  uuidSchema,
  orderChatMessageInputSchema,
  orderItemInputSchema,
  createOrderBodySchema,
  updateOrderBodySchema,
  addOrderItemsBodySchema,
  addOrderMessagesBodySchema,
  listOrdersQuerySchema,
};
