const { prisma } = require('../config/prisma');
const { predictRisk } = require('./ai.service');
const { toE164 } = require('../utils/phone');
const { NotFoundError, ConflictError, ValidationError } = require('../utils/errors');
const {
  DEFAULT_ITEM_KATEGORI,
  DEFAULT_ITEM_JUMLAH,
  DEFAULT_ITEM_SATUAN,
  DEFAULT_ITEM_ESTIMASI_NILAI,
} = require('../validators/items.validator');

const CORE_ORDER_FIELD_MAP = {
  external_session_id: 'externalSessionId',
  idempotency_key: 'idempotencyKey',
  status: 'status',
  package_ref: 'packageRef',
  hawb: 'hawb',
  gross_weight_kg: 'grossWeightKg',
  currency: 'currency',
  item_summary: 'itemSummary',
  notes: 'notes',
};

const SHIPPER_FIELD_MAP = {
  shipper_name: 'name',
  shipper_address: 'address',
  shipper_phone: 'phone',
};

const CONSIGNEE_FIELD_MAP = {
  consignee_name: 'name',
  consignee_address: 'address',
  consignee_phone: 'phone',
  consignee_postal_code: 'postalCode',
  consignee_korean_name: 'koreanName',
  consignee_korean_address: 'koreanAddress',
  pccc: 'pccc',
};

const CUSTOMS_FIELD_MAP = {
  ecommerce_type: 'ecommerceType',
  forwarder_code: 'forwarderCode',
  account_code: 'accountCode',
  product_url: 'productUrl',
  overseas_seller_code: 'overseasSellerCode',
  overseas_seller_name: 'overseasSellerName',
  purchasing_agent_code: 'purchasingAgentCode',
  purchasing_agent_name: 'purchasingAgentName',
  marketplace_code: 'marketplaceCode',
  marketplace_name: 'marketplaceName',
  external_order_number: 'externalOrderNumber',
};

function toNullableNumber(val) {
  if (val === null || val === undefined) return null;
  const num = Number(val);
  return Number.isNaN(num) ? null : num;
}

function buildItemSummary(items) {
  const names = (items || [])
    .map((item) => (item.namaBarang || item.nama_barang || '').trim())
    .filter(Boolean);
  return names.length > 0 ? names.join(', ') : null;
}

function extractMappedFields(data, fieldMap) {
  const mapped = {};
  for (const [snakeKey, targetKey] of Object.entries(fieldMap)) {
    if (Object.prototype.hasOwnProperty.call(data, snakeKey) && data[snakeKey] !== undefined) {
      mapped[targetKey] = data[snakeKey];
    }
  }
  return mapped;
}

function hasNonNullValues(obj) {
  return Object.values(obj).some((val) => val !== null && val !== undefined);
}

function normalizeChatMessagePayloads(data, sessionId = null) {
  if (Array.isArray(data.chat_messages) && data.chat_messages.length > 0) {
    return data.chat_messages.map((msg) => {
      const direction = msg.direction || 'in';
      const senderRole = msg.sender_role || (direction === 'out' ? 'bot' : 'customer');
      return {
        sessionId: sessionId || null,
        direction,
        senderRole,
        messageType: msg.message_type || 'text',
        text: msg.text,
        wamid: msg.wamid ?? null,
        intent: msg.intent ?? 'order',
        metadata: msg.metadata ?? {},
        sentAt: msg.sent_at ? new Date(msg.sent_at) : new Date(),
      };
    });
  }

  if (typeof data.raw_whatsapp_message === 'string' && data.raw_whatsapp_message.trim()) {
    return [
      {
        sessionId: sessionId || null,
        direction: 'in',
        senderRole: 'customer',
        messageType: 'text',
        text: data.raw_whatsapp_message.trim(),
        wamid: null,
        intent: 'order',
        metadata: {},
        sentAt: new Date(),
      },
    ];
  }

  return [];
}

function serializeChatMessage(msg) {
  return {
    id: msg.id,
    order_id: msg.orderId ?? null,
    session_id: msg.sessionId ?? null,
    direction: msg.direction,
    sender_role: msg.senderRole || (msg.direction === 'out' ? 'bot' : 'customer'),
    message_type: msg.messageType || 'text',
    text: msg.text,
    wamid: msg.wamid ?? null,
    intent: msg.intent ?? null,
    metadata: msg.metadata ?? {},
    sent_at: msg.sentAt ? msg.sentAt.toISOString() : msg.createdAt.toISOString(),
    created_at: msg.createdAt.toISOString(),
  };
}

function buildRawWhatsappSummary(chatMessages) {
  if (!Array.isArray(chatMessages) || chatMessages.length === 0) return null;
  const incoming = chatMessages.filter((m) => m.direction === 'in').map((m) => m.text).filter(Boolean);
  if (incoming.length > 0) return incoming.join('\n');
  const all = chatMessages.map((m) => m.text).filter(Boolean);
  return all.length > 0 ? all.join('\n') : null;
}

function serializeOrderItem(item) {
  return {
    id: item.id,
    order_id: item.orderId ?? null,
    item_position: item.itemPosition ?? null,
    nama_barang: item.namaBarang,
    kategori: item.kategori,
    brand_info: item.brandInfo ?? null,
    jumlah: item.jumlah,
    satuan: item.satuan,
    estimasi_nilai: Number(item.estimasiNilai),
    declared_value: toNullableNumber(item.declaredValue),
    negara_tujuan: item.negaraTujuan ?? null,
    risk_level: item.riskLevel ?? null,
    risk_score: toNullableNumber(item.riskScore),
    risk_reason: item.riskReason ?? null,
    risk_model_version: item.riskModelVersion ?? null,
    is_dangerous: Boolean(item.isDangerous),
    status: item.status,
    source: item.source,
    original_message: item.originalMessage ?? null,
    catatan_admin: item.catatanAdmin ?? null,
    created_at: item.createdAt.toISOString(),
    updated_at: item.updatedAt.toISOString(),
    approved_at: item.approvedAt ? item.approvedAt.toISOString() : null,
  };
}

function serializeOrder(order) {
  const activeItems = Array.isArray(order.items) ? order.items : [];
  const rawChats = Array.isArray(order.chatMessages) ? order.chatMessages : [];
  const serializedChats = rawChats.map(serializeChatMessage);

  const shipper = order.shipper || {};
  const consignee = order.consignee || {};
  const customs = order.customsMetadata || {};

  const totalQuantity = activeItems.reduce((sum, item) => sum + (Number(item.jumlah) || 0), 0);
  const totalDeclaredValue = activeItems.reduce((sum, item) => {
    const val =
      item.declaredValue !== null && item.declaredValue !== undefined
        ? Number(item.declaredValue)
        : Number(item.estimasiNilai || 0);
    return sum + val;
  }, 0);

  return {
    id: order.id,
    session_id: order.sessionId ?? null,
    external_session_id: order.externalSessionId ?? null,
    idempotency_key: order.idempotencyKey ?? null,
    status: order.status,
    package_ref: order.packageRef ?? null,
    hawb: order.hawb ?? null,
    gross_weight_kg: toNullableNumber(order.grossWeightKg),
    currency: order.currency || 'IDR',
    item_summary: order.itemSummary ?? buildItemSummary(activeItems),
    shipper_name: shipper.name ?? order.shipperName ?? null,
    shipper_address: shipper.address ?? order.shipperAddress ?? null,
    shipper_phone: shipper.phone ?? order.shipperPhone ?? null,
    consignee_name: consignee.name ?? order.consigneeName ?? null,
    consignee_address: consignee.address ?? order.consigneeAddress ?? null,
    consignee_phone: consignee.phone ?? order.consigneePhone ?? null,
    consignee_postal_code: consignee.postalCode ?? order.consigneePostalCode ?? null,
    consignee_korean_name: consignee.koreanName ?? order.consigneeKoreanName ?? null,
    consignee_korean_address: consignee.koreanAddress ?? order.consigneeKoreanAddress ?? null,
    pccc: consignee.pccc ?? order.pccc ?? null,
    ecommerce_type: customs.ecommerceType ?? order.ecommerceType ?? null,
    forwarder_code: customs.forwarderCode ?? order.forwarderCode ?? null,
    account_code: customs.accountCode ?? order.accountCode ?? null,
    product_url: customs.productUrl ?? order.productUrl ?? null,
    overseas_seller_code: customs.overseasSellerCode ?? order.overseasSellerCode ?? null,
    overseas_seller_name: customs.overseasSellerName ?? order.overseasSellerName ?? null,
    purchasing_agent_code: customs.purchasingAgentCode ?? order.purchasingAgentCode ?? null,
    purchasing_agent_name: customs.purchasingAgentName ?? order.purchasingAgentName ?? null,
    marketplace_code: customs.marketplaceCode ?? order.marketplaceCode ?? null,
    marketplace_name: customs.marketplaceName ?? order.marketplaceName ?? null,
    external_order_number: customs.externalOrderNumber ?? order.externalOrderNumber ?? null,
    notes: order.notes ?? null,
    raw_whatsapp_message: buildRawWhatsappSummary(serializedChats),
    chat_message_count: serializedChats.length,
    chat_messages: serializedChats,
    total_quantity: totalQuantity,
    total_declared_value: Number(totalDeclaredValue.toFixed(2)),
    total_item_count: activeItems.length,
    items: activeItems.map(serializeOrderItem),
    created_at: order.createdAt.toISOString(),
    updated_at: order.updatedAt.toISOString(),
  };
}

const ORDER_INCLUDE = {
  items: {
    where: { status: { not: 'deleted' } },
    orderBy: [{ itemPosition: 'asc' }, { createdAt: 'asc' }],
  },
  shipper: true,
  consignee: true,
  customsMetadata: true,
  chatMessages: {
    orderBy: [{ sentAt: 'asc' }, { createdAt: 'asc' }],
  },
};

/**
 * Resolves risk scoring for an item: trusts pre-scored FastAPI risk fields only for internal service calls.
 */
async function resolveItemRisk(itemData, authType, requestId) {
  if (authType === 'internal_service' && itemData.risk_level) {
    const isHigh = itemData.is_dangerous ?? itemData.risk_level === 'high';
    return {
      riskLevel: itemData.risk_level,
      riskScore: itemData.risk_score ?? null,
      riskReason: itemData.risk_reason ?? null,
      riskModelVersion: itemData.risk_model_version ?? null,
      isDangerous: Boolean(isHigh),
    };
  }

  const risk = await predictRisk(
    {
      nama_barang: itemData.nama_barang,
      kategori: itemData.kategori || DEFAULT_ITEM_KATEGORI,
      negara_tujuan: itemData.negara_tujuan ?? null,
    },
    requestId
  );

  return {
    riskLevel: risk ? risk.risk_level : null,
    riskScore: risk ? risk.risk_score : null,
    riskReason: risk ? (risk.reason ?? null) : null,
    riskModelVersion: risk ? (risk.model_version ?? null) : null,
    isDangerous: risk ? Boolean(risk.is_dangerous ?? risk.risk_level === 'high') : false,
  };
}

function buildItemCreatePayload(itemData, riskFields, authType, defaultPosition) {
  return {
    itemPosition: itemData.item_position ?? defaultPosition,
    namaBarang: itemData.nama_barang,
    kategori: itemData.kategori || DEFAULT_ITEM_KATEGORI,
    brandInfo: itemData.brand_info ?? null,
    jumlah: itemData.jumlah ?? DEFAULT_ITEM_JUMLAH,
    satuan: itemData.satuan || DEFAULT_ITEM_SATUAN,
    estimasiNilai: BigInt(itemData.estimasi_nilai ?? DEFAULT_ITEM_ESTIMASI_NILAI),
    declaredValue: itemData.declared_value ?? null,
    negaraTujuan: itemData.negara_tujuan ?? null,
    catatanAdmin: itemData.catatan_admin ?? null,
    originalMessage: itemData.original_message ?? null,
    ...riskFields,
    status: 'pending',
    source: authType === 'internal_service' ? 'ai_api' : 'manual',
  };
}

/**
 * Recomputes and updates order.itemSummary from non-deleted items.
 */
async function syncOrderItemSummary(orderId, db = prisma) {
  if (!orderId) return null;
  const items = await db.item.findMany({
    where: { orderId, status: { not: 'deleted' } },
    orderBy: [{ itemPosition: 'asc' }, { createdAt: 'asc' }],
    select: { namaBarang: true },
  });
  const summary = buildItemSummary(items);
  await db.order.update({
    where: { id: orderId },
    data: { itemSummary: summary },
  });
  return summary;
}

async function resolveSessionIdFromPhone(rawPhone) {
  if (!rawPhone) return null;
  let phoneE164;
  try {
    phoneE164 = toE164(rawPhone);
  } catch (err) {
    throw new ValidationError('Data tidak valid.', [
      { field: 'customer_phone', message: 'Format nomor telepon tidak valid (E.164).' },
    ]);
  }
  const session = await prisma.session.upsert({
    where: { phoneNumber: phoneE164 },
    update: { lastActiveAt: new Date() },
    create: {
      phoneNumber: phoneE164,
      partialItems: [],
      lastActiveAt: new Date(),
    },
  });
  return session.id;
}

async function createOrder(data, { authType = 'admin', requestId } = {}) {
  if (data.idempotency_key) {
    const existing = await prisma.order.findUnique({
      where: { idempotencyKey: data.idempotency_key },
      include: ORDER_INCLUDE,
    });
    if (existing) {
      return { order: serializeOrder(existing), created: false };
    }
  }

  const sessionId = await resolveSessionIdFromPhone(data.customer_phone);
  const rawItems = Array.isArray(data.items) ? data.items : [];

  const preparedItems = [];
  for (let idx = 0; idx < rawItems.length; idx += 1) {
    const item = rawItems[idx];
    const riskFields = await resolveItemRisk(item, authType, requestId);
    preparedItems.push(buildItemCreatePayload(item, riskFields, authType, idx + 1));
  }

  const coreData = extractMappedFields(data, CORE_ORDER_FIELD_MAP);
  const shipperData = extractMappedFields(data, SHIPPER_FIELD_MAP);
  const consigneeData = extractMappedFields(data, CONSIGNEE_FIELD_MAP);
  const customsData = extractMappedFields(data, CUSTOMS_FIELD_MAP);
  const chatPayloads = normalizeChatMessagePayloads(data, sessionId);

  if (coreData.itemSummary === undefined) {
    coreData.itemSummary = buildItemSummary(preparedItems);
  }

  let created;
  try {
    created = await prisma.$transaction(async (tx) => {
      return tx.order.create({
        data: {
          ...coreData,
          sessionId,
          status: coreData.status || 'open',
          currency: coreData.currency || 'IDR',
          ...(hasNonNullValues(shipperData) ? { shipper: { create: shipperData } } : {}),
          ...(hasNonNullValues(consigneeData) ? { consignee: { create: consigneeData } } : {}),
          ...(hasNonNullValues(customsData) ? { customsMetadata: { create: customsData } } : {}),
          ...(chatPayloads.length > 0 ? { chatMessages: { create: chatPayloads } } : {}),
          ...(preparedItems.length > 0 ? { items: { create: preparedItems } } : {}),
        },
        include: ORDER_INCLUDE,
      });
    });
  } catch (err) {
    if (err && err.code === 'P2002' && data.idempotency_key) {
      const existing = await prisma.order.findUnique({
        where: { idempotencyKey: data.idempotency_key },
        include: ORDER_INCLUDE,
      });
      if (existing) {
        return { order: serializeOrder(existing), created: false };
      }
    }
    throw err;
  }

  return { order: serializeOrder(created), created: true };
}

async function listOrders({ status, external_session_id: externalSessionId, q, page = 1, limit = 20 }) {
  const where = {};
  if (status) where.status = status;
  if (externalSessionId) where.externalSessionId = externalSessionId;
  if (q) {
    where.OR = [
      { hawb: { contains: q, mode: 'insensitive' } },
      { packageRef: { contains: q, mode: 'insensitive' } },
      { itemSummary: { contains: q, mode: 'insensitive' } },
      { shipper: { name: { contains: q, mode: 'insensitive' } } },
      { consignee: { name: { contains: q, mode: 'insensitive' } } },
    ];
  }

  const skip = (page - 1) * limit;
  const [orders, total] = await Promise.all([
    prisma.order.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }],
      skip,
      take: limit,
      include: ORDER_INCLUDE,
    }),
    prisma.order.count({ where }),
  ]);

  return {
    data: orders.map(serializeOrder),
    meta: {
      page,
      limit,
      total,
      total_pages: total === 0 ? 0 : Math.ceil(total / limit),
    },
  };
}

async function getOrderById(id) {
  const order = await prisma.order.findUnique({
    where: { id },
    include: ORDER_INCLUDE,
  });
  if (!order) {
    throw new NotFoundError('Order tidak ditemukan.');
  }
  return serializeOrder(order);
}

async function updateOrder(id, data) {
  const existing = await prisma.order.findUnique({ where: { id } });
  if (!existing) {
    throw new NotFoundError('Order tidak ditemukan.');
  }

  const coreData = extractMappedFields(data, CORE_ORDER_FIELD_MAP);
  const shipperData = extractMappedFields(data, SHIPPER_FIELD_MAP);
  const consigneeData = extractMappedFields(data, CONSIGNEE_FIELD_MAP);
  const customsData = extractMappedFields(data, CUSTOMS_FIELD_MAP);

  if (data.customer_phone !== undefined) {
    coreData.sessionId = await resolveSessionIdFromPhone(data.customer_phone);
  }

  const targetSessionId =
    coreData.sessionId !== undefined ? coreData.sessionId : existing.sessionId;
  const chatPayloads = normalizeChatMessagePayloads(data, targetSessionId);

  const updatePayload = {
    ...coreData,
    ...(Object.keys(shipperData).length > 0
      ? { shipper: { upsert: { create: shipperData, update: shipperData } } }
      : {}),
    ...(Object.keys(consigneeData).length > 0
      ? { consignee: { upsert: { create: consigneeData, update: consigneeData } } }
      : {}),
    ...(Object.keys(customsData).length > 0
      ? { customsMetadata: { upsert: { create: customsData, update: customsData } } }
      : {}),
    ...(chatPayloads.length > 0 ? { chatMessages: { create: chatPayloads } } : {}),
  };

  const updated = await prisma.order.update({
    where: { id },
    data: updatePayload,
    include: ORDER_INCLUDE,
  });

  return serializeOrder(updated);
}

async function addItemsToOrder(orderId, rawItemsInput, options = {}) {
  const { authType = 'admin', requestId, raw_whatsapp_message, chat_messages } = options;
  const existingOrder = await prisma.order.findUnique({ where: { id: orderId } });
  if (!existingOrder) {
    throw new NotFoundError('Order tidak ditemukan.');
  }
  if (existingOrder.status !== 'open') {
    throw new ConflictError(
      'Order yang sudah ditutup tidak dapat ditambah barang.',
      'INVALID_STATUS_TRANSITION'
    );
  }

  const rawItems = Array.isArray(rawItemsInput) ? rawItemsInput : [rawItemsInput];
  const preparedRiskList = [];
  for (const item of rawItems) {
    preparedRiskList.push(await resolveItemRisk(item, authType, requestId));
  }

  const chatPayloads = normalizeChatMessagePayloads(
    { raw_whatsapp_message, chat_messages },
    existingOrder.sessionId
  );

  await prisma.$transaction(async (tx) => {
    const agg = await tx.item.aggregate({
      where: { orderId, status: { not: 'deleted' } },
      _max: { itemPosition: true },
    });
    let nextPos = (agg._max?.itemPosition || 0) + 1;

    for (let idx = 0; idx < rawItems.length; idx += 1) {
      const payload = buildItemCreatePayload(rawItems[idx], preparedRiskList[idx], authType, nextPos);
      nextPos = Math.max(nextPos, payload.itemPosition + 1);
      await tx.item.create({
        data: {
          ...payload,
          orderId,
        },
      });
    }

    for (const msg of chatPayloads) {
      await tx.chatMessage.create({
        data: {
          ...msg,
          orderId,
        },
      });
    }

    await syncOrderItemSummary(orderId, tx);
  });

  return getOrderById(orderId);
}

async function getOrderMessages(orderId) {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    select: {
      id: true,
      chatMessages: {
        orderBy: [{ sentAt: 'asc' }, { createdAt: 'asc' }],
      },
    },
  });
  if (!order) {
    throw new NotFoundError('Order tidak ditemukan.');
  }

  const serialized = order.chatMessages.map(serializeChatMessage);
  return {
    order_id: order.id,
    chat_message_count: serialized.length,
    raw_whatsapp_message: buildRawWhatsappSummary(serialized),
    chat_messages: serialized,
  };
}

async function addMessagesToOrder(orderId, body) {
  const existingOrder = await prisma.order.findUnique({
    where: { id: orderId },
    select: { id: true, sessionId: true },
  });
  if (!existingOrder) {
    throw new NotFoundError('Order tidak ditemukan.');
  }

  const normalizedInput = body && typeof body.text === 'string' ? { chat_messages: [body] } : body;
  const chatPayloads = normalizeChatMessagePayloads(normalizedInput, existingOrder.sessionId);

  if (chatPayloads.length === 0) {
    throw new ValidationError('Data tidak valid.', [
      { field: 'chat_messages', message: 'Minimal satu pesan harus dikirim.' },
    ]);
  }

  await prisma.$transaction(async (tx) => {
    for (const msg of chatPayloads) {
      await tx.chatMessage.create({
        data: {
          ...msg,
          orderId,
        },
      });
    }
  });

  return getOrderMessages(orderId);
}

module.exports = {
  buildItemSummary,
  syncOrderItemSummary,
  resolveItemRisk,
  serializeChatMessage,
  serializeOrder,
  createOrder,
  listOrders,
  getOrderById,
  updateOrder,
  addItemsToOrder,
  getOrderMessages,
  addMessagesToOrder,
};
