const { prisma } = require('../config/prisma');
const { predictRisk } = require('./ai.service');
const { NotFoundError, ConflictError } = require('../utils/errors');

/**
 * Serializes a Prisma Item (with optional order.session) to API_CONTRACT 3.1 shape.
 */
function serializeItem(item) {
  return {
    id: item.id,
    order_id: item.orderId ?? null,
    nama_barang: item.namaBarang,
    kategori: item.kategori,
    jumlah: item.jumlah,
    satuan: item.satuan,
    estimasi_nilai: Number(item.estimasiNilai),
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

async function listItems({ status, risk, q, sort = 'newest', page = 1, limit = 20 }) {
  const where = {
    status: status ? status : { not: 'deleted' },
  };

  if (risk) {
    where.riskLevel = risk;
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

async function createManualItem(data, requestId) {
  const risk = await predictRisk(
    {
      nama_barang: data.nama_barang,
      kategori: data.kategori,
      negara_tujuan: data.negara_tujuan ?? null,
    },
    requestId
  );

  const created = await prisma.item.create({
    data: {
      orderId: null,
      namaBarang: data.nama_barang,
      kategori: data.kategori,
      jumlah: data.jumlah,
      satuan: data.satuan,
      estimasiNilai: BigInt(data.estimasi_nilai),
      negaraTujuan: data.negara_tujuan ?? null,
      catatanAdmin: data.catatan_admin ?? null,
      riskLevel: risk ? risk.risk_level : null,
      riskScore: risk ? risk.risk_score : null,
      riskReason: risk ? (risk.reason ?? null) : null,
      riskModelVersion: risk ? (risk.model_version ?? null) : null,
      isDangerous: risk ? Boolean(risk.is_dangerous ?? risk.risk_level === 'high') : false,
      status: 'pending',
      source: 'manual',
    },
  });

  return serializeItem(created);
}

async function updateItem(id, data, requestId) {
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

  const riskInputsChanged =
    existing.namaBarang !== data.nama_barang ||
    existing.kategori !== data.kategori ||
    (existing.negaraTujuan ?? null) !== (data.negara_tujuan ?? null);

  let riskPatch = {};
  if (riskInputsChanged) {
    const risk = await predictRisk(
      {
        nama_barang: data.nama_barang,
        kategori: data.kategori,
        negara_tujuan: data.negara_tujuan ?? null,
      },
      requestId
    );
    riskPatch = {
      riskLevel: risk ? risk.risk_level : null,
      riskScore: risk ? risk.risk_score : null,
      riskReason: risk ? (risk.reason ?? null) : null,
      riskModelVersion: risk ? (risk.model_version ?? null) : null,
      isDangerous: risk ? Boolean(risk.is_dangerous ?? risk.risk_level === 'high') : false,
    };
  }

  const updated = await prisma.item.update({
    where: { id },
    data: {
      namaBarang: data.nama_barang,
      kategori: data.kategori,
      jumlah: data.jumlah,
      satuan: data.satuan,
      estimasiNilai: BigInt(data.estimasi_nilai),
      negaraTujuan: data.negara_tujuan ?? null,
      catatanAdmin: data.catatan_admin ?? null,
      ...riskPatch,
    },
    include: {
      order: {
        include: {
          session: { select: { phoneNumber: true } },
        },
      },
    },
  });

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

  if (existing.riskLevel === 'high' && confirmHighRisk !== true) {
    throw new ConflictError(
      'Barang ini memiliki risiko tinggi dan memerlukan konfirmasi eksplisit.',
      'HIGH_RISK_CONFIRMATION_REQUIRED'
    );
  }

  const now = new Date();
  const updatedCount = await prisma.item.updateMany({
    where: { id, status: 'pending' },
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
