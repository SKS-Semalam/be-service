const ExcelJS = require('exceljs');
const { prisma } = require('../config/prisma');
const { NotFoundError } = require('../utils/errors');

const DEFAULT_CUSTOMS_SLOTS = 21;

const FIXED_CUSTOMS_COLUMNS = [
  { col: 1, ko: 'HAWB', en: 'HAWB', width: 16, highlight: 'info', numFmt: '@' },
  { col: 2, ko: '', en: 'Package Ref No.', width: 16, highlight: 'info', numFmt: '@' },
  { col: 3, ko: '', en: 'Goods Summary', width: 42, highlight: 'info', numFmt: '@' },
  { col: 4, ko: ' ', en: 'Reserved', width: 12, highlight: 'primary', numFmt: '@' },
  { col: 5, ko: 'W/T', en: 'Gross Weight (kg)', width: 18, highlight: 'primary', numFmt: '0.00' },
  { col: 6, ko: 'VALUE', en: 'Total Declared Value', width: 20, highlight: 'primary', numFmt: '0.00' },
  { col: 7, ko: 'SHIPPER', en: 'Shipper Name', width: 18, highlight: 'primary', numFmt: '@' },
  { col: 8, ko: 'SHIPPER ADDRESS', en: 'Shipper Address', width: 24, highlight: 'primary', numFmt: '@' },
  { col: 9, ko: 'CONSIGNEE', en: 'Consignee Name', width: 26, highlight: 'primary', numFmt: '@' },
  { col: 10, ko: 'CONSIGNEEADDRESS', en: 'Consignee Address', width: 46, highlight: 'primary', numFmt: '@' },
  { col: 11, ko: 'TEL-NO.', en: 'Consignee Phone', width: 18, highlight: 'primary', numFmt: '@' },
  { col: 12, ko: '총수량', en: 'Total Quantity', width: 15, highlight: 'primary', numFmt: '0' },
  { col: 13, ko: 'ZIP_CODE', en: 'Consignee Postal Code', width: 20, highlight: 'primary', numFmt: '@' },
  {
    col: 14,
    ko: '화물운송주선업자부호\n(대리점있을경우대리점부호기재)',
    en: 'Freight Forwarder Code (Agent Code if Applicable)',
    width: 30,
    highlight: 'info',
    numFmt: '@',
  },
  { col: 15, ko: 'URL 주소', en: 'Product URL', width: 24, highlight: 'optional', numFmt: '@' },
  { col: 16, ko: '개인통관부호', en: 'Personal Customs Clearance Code (PCCC)', width: 32, highlight: 'primary', numFmt: '@' },
  { col: 17, ko: 'ACCCODE', en: 'Account Code', width: 16, highlight: 'info', numFmt: '@' },
  { col: 18, ko: '송하인전화번호', en: 'Shipper Phone', width: 18, highlight: 'info', numFmt: '@' },
  { col: 19, ko: '수하인 한글 상호', en: 'Consignee Korean Name', width: 24, highlight: 'info', numFmt: '@' },
  { col: 20, ko: '수하인 한글 주소', en: 'Consignee Korean Address', width: 34, highlight: 'info', numFmt: '@' },
  {
    col: 21,
    ko: '전자상거래 유형\n(A:직접구매\n B:구매대행\n C:배송대행\n Z:파악불가)',
    en: 'E-Commerce Type (A: Direct, B: Purchasing Agent, C: Shipping Agent, Z: Unknown)',
    width: 34,
    highlight: 'info',
    numFmt: '@',
  },
  { col: 22, ko: '해외판매자 부호', en: 'Overseas Seller Code', width: 20, highlight: 'info', numFmt: '@' },
  { col: 23, ko: '해외판매자 상호', en: 'Overseas Seller Name', width: 22, highlight: 'info', numFmt: '@' },
  { col: 24, ko: '구매대행업자 부호', en: 'Purchasing Agent Code', width: 22, highlight: 'info', numFmt: '@' },
  { col: 25, ko: '구매대행업자 상호', en: 'Purchasing Agent Name', width: 22, highlight: 'info', numFmt: '@' },
  { col: 26, ko: '판매중계자 부호', en: 'Marketplace / Intermediary Code', width: 26, highlight: 'info', numFmt: '@' },
  { col: 27, ko: '판매중계자 상호', en: 'Marketplace / Intermediary Name', width: 26, highlight: 'info', numFmt: '@' },
  { col: 28, ko: '주문번호', en: 'Order Number', width: 18, highlight: 'info', numFmt: '@' },
  { col: 29, ko: '상세물품 항목수', en: 'Total Item Line Count', width: 20, highlight: 'optional', numFmt: '0' },
];

const FILLS = {
  primary: { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFF59D' } },
  optional: { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFD9D9D9' } },
  info: { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDDEBF7' } },
};

const BORDER_THIN = {
  top: { style: 'thin', color: { argb: 'FFBFBFBF' } },
  left: { style: 'thin', color: { argb: 'FFBFBFBF' } },
  bottom: { style: 'thin', color: { argb: 'FFBFBFBF' } },
  right: { style: 'thin', color: { argb: 'FFBFBFBF' } },
};

function colToLetter(colIndex) {
  let n = colIndex;
  let letters = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    letters = String.fromCharCode(65 + rem) + letters;
    n = Math.floor((n - 1) / 26);
  }
  return letters;
}

function escapeCsvCell(value) {
  let str = String(value ?? '');
  const isPhoneOrNumber = /^[+-]?\d[\d\s\-().]*$/.test(str);
  if (/^[=@\t\r]/.test(str) || (/^[+-]/.test(str) && !isPhoneOrNumber)) {
    str = `'${str}`;
  }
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

function buildCustomsColumns(slotCount) {
  const columns = [...FIXED_CUSTOMS_COLUMNS];
  for (let i = 1; i <= slotCount; i += 1) {
    const baseCol = 30 + (i - 1) * 5;
    columns.push(
      {
        col: baseCol,
        ko: `${i}. 상세물품명의 품명`,
        en: `Item ${i} Description`,
        width: 24,
        highlight: 'primary',
        numFmt: '@',
      },
      {
        col: baseCol + 1,
        ko: '상품에 대한종류 -물품정보 (상표.MEN/여성/유아)',
        en: `Item ${i} Category / Brand (Brand.Men/Women/Kids)`,
        width: 30,
        highlight: 'primary',
        numFmt: '@',
      },
      {
        col: baseCol + 2,
        ko: '물품의 수량',
        en: `Item ${i} Quantity`,
        width: 14,
        highlight: 'primary',
        numFmt: '0',
      },
      {
        col: baseCol + 3,
        ko: '물품의 수량 단위',
        en: `Item ${i} Unit`,
        width: 12,
        highlight: 'primary',
        numFmt: '@',
      },
      {
        col: baseCol + 4,
        ko: '물품의 가격',
        en: `Item ${i} Value`,
        width: 14,
        highlight: 'primary',
        numFmt: '0.00',
      }
    );
  }
  return columns;
}

function buildSummaryFormula(rowNum, slotCount) {
  const refs = [];
  for (let i = 0; i < slotCount; i += 1) {
    refs.push(`${colToLetter(30 + i * 5)}${rowNum}`);
  }
  const parts = refs.map((ref) => `IF(${ref}="","",", "&${ref})`).join('&');
  return `MID(${parts},3,1000)`;
}

function buildSumFormula(rowNum, slotCount, offsetInBlock) {
  const refs = [];
  for (let i = 0; i < slotCount; i += 1) {
    refs.push(`${colToLetter(30 + i * 5 + offsetInBlock)}${rowNum}`);
  }
  return `SUM(${refs.join(',')})`;
}

function buildItemCountFormula(rowNum, slotCount) {
  const refs = [];
  for (let i = 0; i < slotCount; i += 1) {
    refs.push(`${colToLetter(30 + i * 5)}${rowNum}`);
  }
  return `COUNTA(${refs.join(',')})`;
}

function resolveItemValue(item) {
  if (item.declaredValue !== null && item.declaredValue !== undefined) {
    return Number(item.declaredValue);
  }
  return Number(item.estimasiNilai || 0);
}

/**
 * Groups approved items by orderId (items without orderId become standalone rows).
 */
function groupItemsByOrder(items) {
  const orderGroups = new Map();
  const result = [];

  for (const item of items) {
    if (item.orderId) {
      let group = orderGroups.get(item.orderId);
      if (!group) {
        group = { order: item.order || null, items: [] };
        orderGroups.set(item.orderId, group);
        result.push(group);
      }
      group.items.push(item);
    } else {
      result.push({ order: null, items: [item] });
    }
  }

  for (const group of result) {
    group.items.sort((a, b) => {
      const posA = a.itemPosition ?? Number.MAX_SAFE_INTEGER;
      const posB = b.itemPosition ?? Number.MAX_SAFE_INTEGER;
      if (posA !== posB) return posA - posB;
      const timeA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
      const timeB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
      return timeA - timeB;
    });
  }

  return result;
}

async function exportLegacyManifest(items, format, filename) {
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

function flattenOrderForExport(rawOrder) {
  if (!rawOrder) return {};
  const shipper = rawOrder.shipper || {};
  const consignee = rawOrder.consignee || {};
  const customs = rawOrder.customsMetadata || {};

  return {
    id: rawOrder.id,
    packageRef: rawOrder.packageRef,
    hawb: rawOrder.hawb,
    grossWeightKg: rawOrder.grossWeightKg,
    currency: rawOrder.currency,
    itemSummary: rawOrder.itemSummary,
    notes: rawOrder.notes,
    shipperName: shipper.name ?? rawOrder.shipperName ?? null,
    shipperAddress: shipper.address ?? rawOrder.shipperAddress ?? null,
    shipperPhone: shipper.phone ?? rawOrder.shipperPhone ?? null,
    consigneeName: consignee.name ?? rawOrder.consigneeName ?? null,
    consigneeAddress: consignee.address ?? rawOrder.consigneeAddress ?? null,
    consigneePhone: consignee.phone ?? rawOrder.consigneePhone ?? null,
    consigneePostalCode: consignee.postalCode ?? rawOrder.consigneePostalCode ?? null,
    consigneeKoreanName: consignee.koreanName ?? rawOrder.consigneeKoreanName ?? null,
    consigneeKoreanAddress: consignee.koreanAddress ?? rawOrder.consigneeKoreanAddress ?? null,
    pccc: consignee.pccc ?? rawOrder.pccc ?? null,
    ecommerceType: customs.ecommerceType ?? rawOrder.ecommerceType ?? null,
    forwarderCode: customs.forwarderCode ?? rawOrder.forwarderCode ?? null,
    accountCode: customs.accountCode ?? rawOrder.accountCode ?? null,
    productUrl: customs.productUrl ?? rawOrder.productUrl ?? null,
    overseasSellerCode: customs.overseasSellerCode ?? rawOrder.overseasSellerCode ?? null,
    overseasSellerName: customs.overseasSellerName ?? rawOrder.overseasSellerName ?? null,
    purchasingAgentCode: customs.purchasingAgentCode ?? rawOrder.purchasingAgentCode ?? null,
    purchasingAgentName: customs.purchasingAgentName ?? rawOrder.purchasingAgentName ?? null,
    marketplaceCode: customs.marketplaceCode ?? rawOrder.marketplaceCode ?? null,
    marketplaceName: customs.marketplaceName ?? rawOrder.marketplaceName ?? null,
    externalOrderNumber: customs.externalOrderNumber ?? rawOrder.externalOrderNumber ?? null,
  };
}

function buildGroupCsvValues(group, index, slotCount) {
  const order = flattenOrderForExport(group.order);
  const totalQty = group.items.reduce((sum, item) => sum + (Number(item.jumlah) || 0), 0);
  const totalValue = Number(
    group.items.reduce((sum, item) => sum + resolveItemValue(item), 0).toFixed(2)
  );
  const joinedSummary = group.items
    .map((item) => item.namaBarang)
    .filter(Boolean)
    .join(', ');

  const fixed = [
    order.hawb || '',
    order.packageRef || `SDR ${index + 1}`,
    joinedSummary,
    '',
    order.grossWeightKg !== null && order.grossWeightKg !== undefined ? Number(order.grossWeightKg) : '',
    totalValue,
    order.shipperName || '',
    order.shipperAddress || '',
    order.consigneeName || '',
    order.consigneeAddress || '',
    order.consigneePhone || '',
    totalQty,
    order.consigneePostalCode || '',
    order.forwarderCode || '',
    order.productUrl || '',
    order.pccc || '',
    order.accountCode || '',
    order.shipperPhone || '',
    order.consigneeKoreanName || '',
    order.consigneeKoreanAddress || '',
    order.ecommerceType || '',
    order.overseasSellerCode || '',
    order.overseasSellerName || '',
    order.purchasingAgentCode || '',
    order.purchasingAgentName || '',
    order.marketplaceCode || '',
    order.marketplaceName || '',
    order.externalOrderNumber || '',
    group.items.length,
  ];

  for (let slot = 0; slot < slotCount; slot += 1) {
    const item = group.items[slot];
    if (item) {
      fixed.push(
        item.namaBarang || '',
        item.brandInfo || '',
        Number(item.jumlah) || 0,
        String(item.satuan || '').toUpperCase(),
        resolveItemValue(item)
      );
    } else {
      fixed.push('', '', '', '', '');
    }
  }

  return fixed;
}

async function exportCustomsManifest(items, format, filename) {
  const groups = groupItemsByOrder(items);
  const maxItems = groups.reduce((max, g) => Math.max(max, g.items.length), 0);
  const slotCount = Math.max(DEFAULT_CUSTOMS_SLOTS, maxItems);
  const columns = buildCustomsColumns(slotCount);

  if (format === 'csv') {
    const headerLine = columns.map((c) => escapeCsvCell(c.en)).join(',');
    const lines = groups.map((group, idx) =>
      buildGroupCsvValues(group, idx, slotCount).map(escapeCsvCell).join(',')
    );
    const csvContent = `\uFEFF${headerLine}\n${lines.join('\n')}\n`;
    return {
      filename,
      contentType: 'text/csv; charset=utf-8',
      buffer: Buffer.from(csvContent, 'utf8'),
    };
  }

  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'GO Saudagar';
  workbook.created = new Date();

  const manifestSheet = workbook.addWorksheet('Customs Manifest', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });

  manifestSheet.columns = columns.map((c) => ({
    header: c.en,
    key: `col_${c.col}`,
    width: c.width,
  }));

  const headerRow = manifestSheet.getRow(1);
  headerRow.height = 38;
  columns.forEach((c) => {
    const cell = headerRow.getCell(c.col);
    cell.font = { bold: true, size: 10, name: 'Calibri' };
    cell.fill = FILLS[c.highlight];
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    cell.border = BORDER_THIN;
  });

  const notesEntries = [];

  groups.forEach((group, idx) => {
    const rowNum = idx + 2;
    const row = manifestSheet.getRow(rowNum);
    const order = flattenOrderForExport(group.order);
    const packageRef = order.packageRef || `SDR ${idx + 1}`;
    const totalQty = group.items.reduce((sum, item) => sum + (Number(item.jumlah) || 0), 0);
    const totalValue = Number(
      group.items.reduce((sum, item) => sum + resolveItemValue(item), 0).toFixed(2)
    );
    const joinedSummary = group.items
      .map((item) => item.namaBarang)
      .filter(Boolean)
      .join(', ');

    if (order.hawb) row.getCell(1).value = order.hawb;
    row.getCell(2).value = packageRef;
    row.getCell(3).value = {
      formula: buildSummaryFormula(rowNum, slotCount),
      result: joinedSummary,
    };
    if (order.grossWeightKg !== null && order.grossWeightKg !== undefined) {
      row.getCell(5).value = Number(order.grossWeightKg);
    }
    row.getCell(6).value = {
      formula: buildSumFormula(rowNum, slotCount, 4),
      result: totalValue,
    };
    if (order.shipperName) row.getCell(7).value = order.shipperName;
    if (order.shipperAddress) row.getCell(8).value = order.shipperAddress;
    if (order.consigneeName) row.getCell(9).value = order.consigneeName;
    if (order.consigneeAddress) row.getCell(10).value = order.consigneeAddress;
    if (order.consigneePhone) row.getCell(11).value = order.consigneePhone;
    row.getCell(12).value = {
      formula: buildSumFormula(rowNum, slotCount, 2),
      result: totalQty,
    };
    if (order.consigneePostalCode) row.getCell(13).value = order.consigneePostalCode;
    if (order.forwarderCode) row.getCell(14).value = order.forwarderCode;
    if (order.productUrl) row.getCell(15).value = order.productUrl;
    if (order.pccc) row.getCell(16).value = order.pccc;
    if (order.accountCode) row.getCell(17).value = order.accountCode;
    if (order.shipperPhone) row.getCell(18).value = order.shipperPhone;
    if (order.consigneeKoreanName) row.getCell(19).value = order.consigneeKoreanName;
    if (order.consigneeKoreanAddress) row.getCell(20).value = order.consigneeKoreanAddress;
    if (order.ecommerceType) row.getCell(21).value = order.ecommerceType;
    if (order.overseasSellerCode) row.getCell(22).value = order.overseasSellerCode;
    if (order.overseasSellerName) row.getCell(23).value = order.overseasSellerName;
    if (order.purchasingAgentCode) row.getCell(24).value = order.purchasingAgentCode;
    if (order.purchasingAgentName) row.getCell(25).value = order.purchasingAgentName;
    if (order.marketplaceCode) row.getCell(26).value = order.marketplaceCode;
    if (order.marketplaceName) row.getCell(27).value = order.marketplaceName;
    if (order.externalOrderNumber) row.getCell(28).value = order.externalOrderNumber;
    row.getCell(29).value = {
      formula: buildItemCountFormula(rowNum, slotCount),
      result: group.items.length,
    };

    group.items.forEach((item, itemIdx) => {
      const baseCol = 30 + itemIdx * 5;
      row.getCell(baseCol).value = item.namaBarang;
      if (item.brandInfo) row.getCell(baseCol + 1).value = item.brandInfo;
      row.getCell(baseCol + 2).value = Number(item.jumlah) || 0;
      row.getCell(baseCol + 3).value = String(item.satuan || '').toUpperCase();
      row.getCell(baseCol + 4).value = resolveItemValue(item);
    });

    columns.forEach((c) => {
      const cell = row.getCell(c.col);
      cell.numFmt = c.numFmt;
      cell.font = { size: 10, name: 'Calibri' };
      cell.border = BORDER_THIN;
      cell.alignment = { vertical: 'middle' };
    });

    const hasLinkedOrder = Boolean(group.order);
    const missing = [];
    if (!order.hawb) missing.push('HAWB');
    if (order.grossWeightKg === null || order.grossWeightKg === undefined) missing.push('Gross Weight (kg)');
    if (!order.shipperName) missing.push('Shipper Name');
    if (!order.consigneeName) missing.push('Consignee Name');
    if (!order.pccc) missing.push('PCCC');
    if (!order.ecommerceType) missing.push('E-Commerce Type');

    if (order.notes || !hasLinkedOrder || missing.length > 0) {
      notesEntries.push({
        ref: packageRef,
        note: order.notes || (!hasLinkedOrder ? 'Standalone manual item (no linked order)' : '-'),
        action:
          missing.length > 0
            ? `Missing mandatory customs fields: ${missing.join(', ')}`
            : 'Ready for customs submission',
      });
    }
  });

  // Sheet 2: Notes & Verification
  const notesSheet = workbook.addWorksheet('Notes & Verification');
  notesSheet.columns = [
    { header: 'Package Ref No.', key: 'ref', width: 18 },
    { header: 'Order Notes', key: 'note', width: 52 },
    { header: 'Verification Action Required', key: 'action', width: 58 },
  ];
  notesSheet.getRow(1).font = { bold: true };
  notesSheet.getRow(1).eachCell((cell) => {
    cell.fill = FILLS.info;
    cell.border = BORDER_THIN;
  });

  notesEntries.forEach((entry) => {
    const r = notesSheet.addRow(entry);
    r.eachCell((cell) => {
      cell.alignment = { vertical: 'top', wrapText: true };
      cell.border = BORDER_THIN;
    });
  });

  // Sheet 3: Header Mapping
  const mapSheet = workbook.addWorksheet('Header Mapping');
  mapSheet.columns = [
    { header: 'Column', key: 'letter', width: 10 },
    { header: 'Original Korean / Mixed Header', key: 'ko', width: 46 },
    { header: 'Standardized English Header', key: 'en', width: 52 },
  ];
  mapSheet.getRow(1).font = { bold: true };
  mapSheet.getRow(1).eachCell((cell) => {
    cell.fill = FILLS.info;
    cell.border = BORDER_THIN;
  });

  columns.forEach((c) => {
    const r = mapSheet.addRow({
      letter: colToLetter(c.col),
      ko: c.ko.replace(/\n/g, ' '),
      en: c.en,
    });
    r.eachCell((cell) => {
      cell.border = BORDER_THIN;
      cell.alignment = { vertical: 'middle' };
    });
  });

  const buffer = Buffer.from(await workbook.xlsx.writeBuffer());
  return {
    filename,
    contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer,
  };
}

/**
 * Generates .xlsx or .csv manifest for approved items linked to an order (never includes customer session phone).
 */
async function generateManifestExport({
  format = 'xlsx',
  template = 'customs',
  order_id: orderId,
  from,
  to,
}) {
  const where = {
    status: 'approved',
    orderId: orderId ? orderId : { not: null },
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
      id: true,
      orderId: true,
      itemPosition: true,
      namaBarang: true,
      kategori: true,
      brandInfo: true,
      jumlah: true,
      satuan: true,
      estimasiNilai: true,
      declaredValue: true,
      approvedAt: true,
      createdAt: true,
      order: {
        select: {
          id: true,
          packageRef: true,
          hawb: true,
          grossWeightKg: true,
          currency: true,
          itemSummary: true,
          notes: true,
          shipper: {
            select: {
              name: true,
              address: true,
              phone: true,
            },
          },
          consignee: {
            select: {
              name: true,
              address: true,
              phone: true,
              postalCode: true,
              koreanName: true,
              koreanAddress: true,
              pccc: true,
            },
          },
          customsMetadata: {
            select: {
              ecommerceType: true,
              forwarderCode: true,
              accountCode: true,
              productUrl: true,
              overseasSellerCode: true,
              overseasSellerName: true,
              purchasingAgentCode: true,
              purchasingAgentName: true,
              marketplaceCode: true,
              marketplaceName: true,
              externalOrderNumber: true,
            },
          },
        },
      },
    },
  });

  const eligibleItems = items.filter((item) => Boolean(item.orderId));

  if (eligibleItems.length === 0) {
    throw new NotFoundError(
      'Tidak ada barang berstatus approved yang memiliki order untuk diekspor.',
      'NO_APPROVED_ITEMS'
    );
  }

  const filename = buildFilename(format);

  if (template === 'legacy') {
    return exportLegacyManifest(eligibleItems, format, filename);
  }

  return exportCustomsManifest(eligibleItems, format, filename);
}

module.exports = { generateManifestExport, colToLetter };
