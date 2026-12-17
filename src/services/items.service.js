const { prisma } = require('../config/prisma');
const { resolveItemRisk, syncOrderItemSummary } = require('./orders.service');
const { NotFoundError, ConflictError } = require('../utils/errors');
const {
  DEFAULT_ITEM_KATEGORI,
  DEFAULT_ITEM_JUMLAH,
  DEFAULT_ITEM_SATUAN,
  DEFAULT_ITEM_ESTIMASI_NILAI,
} = require('../validators/items.validator');

function parseServiceOptions(optionsOrRequestId) {
  if (typeof optionsOrRequestId === 'object' && optionsOrRequestId !== null) {
    return {
      authType: optionsOrRequestId.authType || 'admin',
      requestId: optionsOrRequestId.requestId,
    };
  }
  return { authType: 'admin', requestId: optionsOrRequestId };
}

/**
 * Serializes a Prisma Item (with optional order.session) to API_CONTRACT 3.1 shape.
 */
function serializeItem(item) {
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
    declared_value:
      item.declaredValue !== null && item.declaredValue !== undefined
        ? Number(item.declaredValue)
        : null,
    negara_tujuan: item.negaraTujuan ?? null,
    risk_level: item.riskLevel ?? null,
    risk_score: item.riskScore !== null && item.riskScore !== undefined ? Number(item.riskScore) : null,
    risk_reason: item.riskReason ?? null,
    risk_model_version: item.riskModelVersion ?? null,
    is_dangerous: Boolean(item.isDangerous),
    status: item.status,
    source: item.source,
    original_message: item.originalMessage ?? null,
    customer_phone: item.order?.session?.phoneNumber ?? null,
    catatan_admin: item.catatanAdmin ?? null,
    created_at: item.createdAt.toISOString(),
    updated_at: item.updatedAt.toISOString(),
    approved_at: item.approvedAt ? item.approvedAt.toISOString() : null,
  };
}

function buildOrderBy(sort) {
  switch (sort) {
    case 'attention':
      // 'pending' > 'approved' (desc), 'high' < 'low' < 'medium' (asc)
      return [{ status: 'desc' }, { riskLevel: 'asc' }, { createdAt: 'desc' }];
    case 'value_desc':
      return [{ estimasiNilai: 'desc' }, { createdAt: 'desc' }];
    case 'newest':
    default:
      return [{ createdAt: 'desc' }];
  }
}

async function listItems({ status, risk, order_id: orderId, q, sort = 'newest', page = 1, limit = 20 }) {
  const where = {
    status: status ? status : { not: 'deleted' },
  };

  if (risk) {
    where.riskLevel = risk;
  }

  if (orderId) {
    where.orderId = orderId;
  }

  if (q) {
    where.OR = [
      { namaBarang: { contains: q, mode: 'insensitive' } },
      { kategori: { contains: q, mode: 'insensitive' } },
    ];
  }

  const skip = (page - 1) * limit;

  const [items, total, pendingCount, approvedCount, highRiskCount] = await Promise.all([
    prisma.item.findMany({
      where,
      orderBy: buildOrderBy(sort),
      skip,
      take: limit,
      include: {
        order: {
          include: {
            session: { select: { phoneNumber: true } },
          },
        },
      },
    }),
    prisma.item.count({ where }),
    prisma.item.count({ where: { status: 'pending' } }),
    prisma.item.count({ where: { status: 'approved' } }),
    prisma.item.count({ where: { riskLevel: 'high', status: { not: 'deleted' } } }),
  ]);

  return {
    data: items.map(serializeItem),
    meta: {
      page,
      limit,
      total,
      total_pages: total === 0 ? 0 : Math.ceil(total / limit),
    },
    summary: {
      pending: pendingCount,
      approved: approvedCount,
      high_risk: highRiskCount,
    },
  };
}

async function getItemById(id) {
  const item = await prisma.item.findUnique({
    where: { id },
    include: {
      order: {
        include: {
          session: { select: { phoneNumber: true } },
        },
      },
    },
  });

  if (!item) {
    throw new NotFoundError('Barang tidak ditemukan.');
  }

  return serializeItem(item);
}

async function createManualItem(data, optionsOrRequestId) {
  const { authType, requestId } = parseServiceOptions(optionsOrRequestId);

  if (data.order_id) {
    const orderExists = await prisma.order.findUnique({
      where: { id: data.order_id },
      select: { id: true },
    });
    if (!orderExists) {
      throw new NotFoundError('Order tidak ditemukan.');
    }
  }

  const riskFields = await resolveItemRisk(data, authType, requestId);

  const created = await prisma.item.create({
    data: {
      orderId: data.order_id ?? null,
      itemPosition: data.item_position ?? null,
      namaBarang: data.nama_barang,
      kategori: data.kategori || DEFAULT_ITEM_KATEGORI,
      brandInfo: data.brand_info ?? null,
      jumlah: data.jumlah ?? DEFAULT_ITEM_JUMLAH,
      satuan: data.satuan || DEFAULT_ITEM_SATUAN,
      estimasiNilai: BigInt(data.estimasi_nilai ?? DEFAULT_ITEM_ESTIMASI_NILAI),
      declaredValue: data.declared_value ?? null,
      negaraTujuan: data.negara_tujuan ?? null,
      catatanAdmin: data.catatan_admin ?? null,
      originalMessage: data.original_message ?? null,
      ...riskFields,
      status: 'pending',
      source: authType === 'internal_service' ? 'ai_api' : 'manual',
    },
  });

  if (created.orderId) {
    await syncOrderItemSummary(created.orderId);
  }

  return serializeItem(created);
}

async function updateItem(id, data, optionsOrRequestId) {
  const { authType, requestId } = parseServiceOptions(optionsOrRequestId);

  const existing = await prisma.item.findUnique({
    where: { id },
    include: {
      order: {
        include: {
          session: { select: { phoneNumber: true } },
        },
      },
    },
  });

  if (!existing) {
    throw new NotFoundError('Barang tidak ditemukan.');
  }

  if (existing.status !== 'pending') {
    throw new ConflictError(
      'Barang yang sudah disetujui atau dihapus tidak dapat diubah.',
      'INVALID_STATUS_TRANSITION'
    );
  }

  if (data.order_id && data.order_id !== existing.orderId) {
    const targetOrder = await prisma.order.findUnique({
      where: { id: data.order_id },
      select: { id: true },
    });
    if (!targetOrder) {
      throw new NotFoundError('Order tidak ditemukan.');
    }
  }

  const nextNamaBarang = data.nama_barang !== undefined ? data.nama_barang : existing.namaBarang;
  const nextKategori = data.kategori !== undefined ? data.kategori : existing.kategori;
  const nextNegaraTujuan =
    data.negara_tujuan !== undefined ? data.negara_tujuan : (existing.negaraTujuan ?? null);

  const riskInputsChanged =
    existing.namaBarang !== nextNamaBarang ||
    existing.kategori !== nextKategori ||
    (existing.negaraTujuan ?? null) !== nextNegaraTujuan;

  let riskPatch = {};
  if (riskInputsChanged || (authType === 'internal_service' && data.risk_level)) {
    riskPatch = await resolveItemRisk(
      {
        ...data,
        nama_barang: nextNamaBarang,
        kategori: nextKategori,
        negara_tujuan: nextNegaraTujuan,
      },
      authType,
      requestId
    );
  }

  const updateData = { ...riskPatch };
  if (data.order_id !== undefined) updateData.orderId = data.order_id;
  if (data.item_position !== undefined) updateData.itemPosition = data.item_position;
  if (data.nama_barang !== undefined) updateData.namaBarang = data.nama_barang;
  if (data.kategori !== undefined) updateData.kategori = data.kategori;
  if (data.brand_info !== undefined) updateData.brandInfo = data.brand_info;
  if (data.jumlah !== undefined) updateData.jumlah = data.jumlah;
  if (data.satuan !== undefined) updateData.satuan = data.satuan;
  if (data.estimasi_nilai !== undefined) updateData.estimasiNilai = BigInt(data.estimasi_nilai);
  if (data.declared_value !== undefined) updateData.declaredValue = data.declared_value;
  if (data.negara_tujuan !== undefined) updateData.negaraTujuan = data.negara_tujuan;
  if (data.catatan_admin !== undefined) updateData.catatanAdmin = data.catatan_admin;
  if (data.original_message !== undefined) updateData.originalMessage = data.original_message;

  const updated = await prisma.item.update({
    where: { id },
    data: updateData,
    include: {
      order: {
        include: {
          session: { select: { phoneNumber: true } },
        },
      },
    },
  });

  if (existing.orderId && existing.orderId !== updated.orderId) {
    await syncOrderItemSummary(existing.orderId);
  }
  if (updated.orderId) {
    await syncOrderItemSummary(updated.orderId);
  }

  return serializeItem(updated);
}

async function softDeleteItem(id) {
  const result = await prisma.item.updateMany({
    where: {
      id,
      status: { in: ['pending', 'approved'] },
    },
    data: {
      status: 'deleted',
      deletedAt: new Date(),
    },
  });

  if (result.count === 0) {
    const exists = await prisma.item.findUnique({ where: { id }, select: { id: true, status: true } });
    if (!exists) {
      throw new NotFoundError('Barang tidak ditemukan.');
    }
    throw new ConflictError('Barang sudah dihapus sebelumnya.', 'INVALID_STATUS_TRANSITION');
  }

  const deletedItem = await prisma.item.findUnique({
    where: { id },
    select: { orderId: true },
  });
  if (deletedItem?.orderId) {
    await syncOrderItemSummary(deletedItem.orderId);
  }
}

async function approveItem(id, adminId, confirmHighRisk = false) {
  const existing = await prisma.item.findUnique({
    where: { id },
  });

  if (!existing) {
    throw new NotFoundError('Barang tidak ditemukan.');
  }

  if (existing.status !== 'pending') {
    throw new ConflictError(
      'Hanya barang berstatus pending yang dapat disetujui.',
      'INVALID_STATUS_TRANSITION'
    );
  }

  if (!Number.isInteger(existing.jumlah) || existing.jumlah < 1) {
    throw new ConflictError(
      'Jumlah barang harus minimal 1 sebelum dapat disetujui.',
      'INVALID_QUANTITY_FOR_APPROVAL'
    );
  }

  if (existing.riskLevel === 'high' && confirmHighRisk !== true) {
    throw new ConflictError(
      'Barang ini memiliki risiko tinggi dan memerlukan konfirmasi eksplisit.',
      'HIGH_RISK_CONFIRMATION_REQUIRED'
    );
  }

  const now = new Date();
  const updatedCount = await prisma.item.updateMany({
    where: { id, status: 'pending', jumlah: { gte: 1 } },
    data: {
      status: 'approved',
      approvedAt: now,
      approvedBy: adminId || null,
    },
  });

  if (updatedCount.count === 0) {
    throw new ConflictError('Status barang berubah sebelum disetujui.', 'INVALID_STATUS_TRANSITION');
  }

  return getItemById(id);
}

module.exports = {
  serializeItem,
  listItems,
  getItemById,
  createManualItem,
  updateItem,
  softDeleteItem,
  approveItem,
};
