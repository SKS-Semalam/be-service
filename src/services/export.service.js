const ExcelJS = require('exceljs');
const { prisma } = require('../config/prisma');
const { NotFoundError } = require('../utils/errors');

function escapeCsvCell(value) {
  const str = String(value ?? '');
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function buildFilename(format) {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const stamp = `${now.getUTCFullYear()}${pad(now.getUTCMonth() + 1)}${pad(now.getUTCDate())}_${pad(now.getUTCHours())}${pad(now.getUTCMinutes())}`;
  return `manifes_${stamp}.${format}`;
}

/**
 * Generates .xlsx or .csv manifest for approved items only (never includes customer_phone).
 */
async function generateManifestExport({ format = 'xlsx', from, to }) {
  const where = {
    status: 'approved',
  };

  if (from || to) {
    where.approvedAt = {};
    if (from) {
      where.approvedAt.gte = new Date(`${from}T00:00:00.000Z`);
    }
    if (to) {
      where.approvedAt.lte = new Date(`${to}T23:59:59.999Z`);
    }
  }

  const items = await prisma.item.findMany({
    where,
    orderBy: [{ approvedAt: 'asc' }, { createdAt: 'asc' }],
    select: {
      namaBarang: true,
      kategori: true,
      jumlah: true,
      satuan: true,
      estimasiNilai: true,
      approvedAt: true,
    },
  });

  if (items.length === 0) {
    throw new NotFoundError('Tidak ada barang berstatus approved untuk diekspor.', 'NO_APPROVED_ITEMS');
  }

  const rows = items.map((item, idx) => ({
    no: idx + 1,
    namaBarang: item.namaBarang,
    kategori: item.kategori,
    jumlah: item.jumlah,
    satuan: item.satuan,
    estimasiNilai: Number(item.estimasiNilai),
    status: 'Disetujui',
    tanggalDisetujui: item.approvedAt ? item.approvedAt.toISOString() : '',
  }));

  const filename = buildFilename(format);

  if (format === 'csv') {
    const header = [
      'No',
      'Nama Barang',
      'Kategori',
      'Jumlah',
      'Satuan',
      'Estimasi Nilai (Rp)',
      'Status',
      'Tanggal Disetujui',
    ].join(',');

    const lines = rows.map((r) =>
      [
        r.no,
        escapeCsvCell(r.namaBarang),
        escapeCsvCell(r.kategori),
        r.jumlah,
        escapeCsvCell(r.satuan),
        r.estimasiNilai,
        escapeCsvCell(r.status),
        escapeCsvCell(r.tanggalDisetujui),
      ].join(',')
    );

    const csvContent = `\uFEFF${header}\n${lines.join('\n')}\n`;
    return {
      filename,
      contentType: 'text/csv; charset=utf-8',
      buffer: Buffer.from(csvContent, 'utf8'),
    };
  }

  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Manifes Barang');

  sheet.columns = [
    { header: 'No', key: 'no', width: 6 },
    { header: 'Nama Barang', key: 'namaBarang', width: 32 },
    { header: 'Kategori', key: 'kategori', width: 18 },
    { header: 'Jumlah', key: 'jumlah', width: 10 },
    { header: 'Satuan', key: 'satuan', width: 12 },
    { header: 'Estimasi Nilai (Rp)', key: 'estimasiNilai', width: 20 },
    { header: 'Status', key: 'status', width: 14 },
    { header: 'Tanggal Disetujui', key: 'tanggalDisetujui', width: 24 },
  ];

  sheet.getRow(1).font = { bold: true };
  sheet.addRows(rows);

  const buffer = Buffer.from(await workbook.xlsx.writeBuffer());
  return {
    filename,
    contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer,
  };
}

module.exports = { generateManifestExport };
