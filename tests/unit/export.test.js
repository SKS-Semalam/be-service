import { describe, it, expect, vi, beforeEach } from 'vitest';
const ExcelJS = require('exceljs');

process.env.NODE_ENV = 'test';

const { prisma } = require('../../src/config/prisma');
const { generateManifestExport } = require('../../src/services/export.service');

describe('Export Service (Korea Customs Format & Legacy Fallback)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('generates 3-sheet Korea Customs .xlsx grouped by orderId with 134 columns (A-ED) and formulas', async () => {
    const order1 = {
      id: '11111111-1111-4111-8111-111111111111',
      packageRef: 'SDR 1',
      hawb: 'HAWB-001',
      grossWeightKg: '3.50',
      currency: 'USD',
      itemSummary: 'KERIPIK, BUMBU RACIK',
      notes: 'MASJID SOESAN (OVAN)',
      shipper: {
        name: 'OVAN',
        address: 'PATI',
        phone: '+628120000001',
      },
      consignee: {
        name: 'GUNAWAN RESTU FERNANDA',
        address: '충청남도 서산시 지곡면 무장산업로 263, 103호',
        phone: '010 2193 9398',
        postalCode: '07342',
        koreanName: null,
        koreanAddress: null,
        pccc: 'P230005391411',
      },
      customsMetadata: {
        ecommerceType: 'C',
        forwarderCode: 'FWD-01',
        accountCode: 'ACC-01',
        productUrl: null,
        overseasSellerCode: null,
        overseasSellerName: null,
        purchasingAgentCode: null,
        purchasingAgentName: null,
        marketplaceCode: null,
        marketplaceName: null,
        externalOrderNumber: 'ORD-100',
      },
      chatMessages: [{ text: 'SECRET RAW CHAT +628111111111' }],
    };

    vi.spyOn(prisma.item, 'findMany').mockResolvedValueOnce([
      {
        id: 'item-2',
        orderId: order1.id,
        itemPosition: 2,
        namaBarang: 'BUMBU RACIK',
        kategori: 'Makanan',
        brandInfo: 'INDOFOOD',
        jumlah: 1,
        satuan: 'pack',
        estimasiNilai: BigInt(25000),
        declaredValue: '1.60',
        approvedAt: new Date('2026-12-01T10:00:00Z'),
        createdAt: new Date('2026-12-01T09:00:00Z'),
        order: order1,
      },
      {
        id: 'item-1',
        orderId: order1.id,
        itemPosition: 1,
        namaBarang: 'KERIPIK',
        kategori: 'Makanan',
        brandInfo: null,
        jumlah: 5,
        satuan: 'pcs',
        estimasiNilai: BigInt(140000),
        declaredValue: '8.80',
        approvedAt: new Date('2026-12-01T10:00:00Z'),
        createdAt: new Date('2026-12-01T09:05:00Z'),
        order: order1,
      },
      {
        id: 'item-standalone',
        orderId: null,
        itemPosition: null,
        namaBarang: 'BATIK',
        kategori: 'Pakaian',
        brandInfo: 'MEN',
        jumlah: 2,
        satuan: 'pcs',
        estimasiNilai: BigInt(300000),
        declaredValue: null,
        approvedAt: new Date('2026-12-01T11:00:00Z'),
        createdAt: new Date('2026-12-01T10:30:00Z'),
        order: null,
      },
    ]);

    const result = await generateManifestExport({ format: 'xlsx' });
    expect(result.filename).toMatch(/^manifes_\d{8}_\d{4}\.xlsx$/);

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(result.buffer);

    expect(wb.worksheets.map((s) => s.name)).toEqual([
      'Customs Manifest',
      'Notes & Verification',
      'Header Mapping',
    ]);

    const manifest = wb.getWorksheet('Customs Manifest');
    expect(manifest.columnCount).toBe(134);
    expect(manifest.rowCount).toBe(2); // Header + 1 order row (item without orderId excluded)

    expect(manifest.getCell('A1').value).toBe('HAWB');
    expect(manifest.getCell('C1').value).toBe('Goods Summary');
    expect(manifest.getCell('G1').value).toBe('Shipper Name');
    expect(manifest.getCell('I1').value).toBe('Consignee Name');
    expect(manifest.getCell('K1').value).toBe('Consignee Phone');
    expect(manifest.getCell('AD1').value).toBe('Item 1 Description');
    expect(manifest.getCell('AF1').value).toBe('Item 1 Quantity');
    expect(manifest.getCell('AG1').value).toBe('Item 1 Unit');
    expect(manifest.getCell('DZ1').value).toBe('Item 21 Description');
    expect(manifest.getCell('ED1').value).toBe('Item 21 Value');

    // Ordered by itemPosition: item-1 (KERIPIK) before item-2 (BUMBU RACIK)
    expect(manifest.getCell('A2').value).toBe('HAWB-001');
    expect(manifest.getCell('B2').value).toBe('SDR 1');
    expect(manifest.getCell('E2').value).toBe(3.5);
    expect(manifest.getCell('G2').value).toBe('OVAN');
    expect(manifest.getCell('I2').value).toBe('GUNAWAN RESTU FERNANDA');
    expect(manifest.getCell('K2').value).toBe('010 2193 9398');
    expect(manifest.getCell('K2').numFmt).toBe('@');
    expect(manifest.getCell('M2').value).toBe('07342');
    expect(manifest.getCell('M2').numFmt).toBe('@');
    expect(manifest.getCell('AD2').value).toBe('KERIPIK');
    expect(manifest.getCell('AF2').value).toBe(5);
    expect(manifest.getCell('AG2').value).toBe('PCS');
    expect(manifest.getCell('AH2').value).toBe(8.8);
    expect(manifest.getCell('AI2').value).toBe('BUMBU RACIK');
    expect(manifest.getCell('AJ2').value).toBe('INDOFOOD');
    expect(manifest.getCell('AK2').value).toBe(1);
    expect(manifest.getCell('AL2').value).toBe('PACK');
    expect(manifest.getCell('AM2').value).toBe(1.6);

    // Dynamic formulas with cached results
    expect(manifest.getCell('C2').value).toMatchObject({
      formula: expect.stringContaining('MID('),
      result: 'KERIPIK, BUMBU RACIK',
    });
    expect(manifest.getCell('F2').value).toMatchObject({
      formula: expect.stringContaining('SUM('),
      result: 10.4,
    });
    expect(manifest.getCell('L2').value).toMatchObject({
      formula: expect.stringContaining('SUM('),
      result: 6,
    });
    expect(manifest.getCell('AC2').value).toMatchObject({
      formula: expect.stringContaining('COUNTA('),
      result: 2,
    });

    // Items without orderId must not be exported
    expect(manifest.getCell('AD3').value).toBeNull();

    // Notes sheet checks
    const notesSheet = wb.getWorksheet('Notes & Verification');
    expect(notesSheet.rowCount).toBeGreaterThanOrEqual(2);
    expect(notesSheet.getCell('B2').value).toContain('MASJID SOESAN');
    expect(notesSheet.getCell('B2').value).not.toContain('SECRET RAW CHAT');
  });

  it('dynamically expands item columns beyond 21 slots when an order has 23 items', async () => {
    const orderId = '22222222-2222-4222-8222-222222222222';
    const items = Array.from({ length: 23 }, (_, idx) => ({
      id: `item-${idx + 1}`,
      orderId,
      itemPosition: idx + 1,
      namaBarang: `Barang ${idx + 1}`,
      kategori: 'Umum',
      brandInfo: null,
      jumlah: 1,
      satuan: 'pcs',
      estimasiNilai: BigInt(10000),
      declaredValue: '1.00',
      approvedAt: new Date('2026-12-01T10:00:00Z'),
      createdAt: new Date('2026-12-01T10:00:00Z'),
      order: {
        id: orderId,
        packageRef: 'SDR 99',
        hawb: null,
        grossWeightKg: null,
        currency: 'USD',
        pccc: null,
        ecommerceType: null,
        notes: null,
      },
    }));

    vi.spyOn(prisma.item, 'findMany').mockResolvedValueOnce(items);

    const result = await generateManifestExport({ format: 'xlsx' });
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(result.buffer);

    const manifest = wb.getWorksheet('Customs Manifest');
    expect(manifest.columnCount).toBe(29 + 23 * 5); // 144 columns
    expect(manifest.getRow(1).getCell(29 + 22 * 5 + 1).value).toBe('Item 23 Description');
    expect(manifest.getRow(2).getCell(29 + 22 * 5 + 1).value).toBe('Barang 23');

    // Missing HAWB, Gross Weight, PCCC, E-Commerce Type flagged on Notes sheet
    const notesSheet = wb.getWorksheet('Notes & Verification');
    expect(notesSheet.getCell('C2').value).toContain('HAWB');
    expect(notesSheet.getCell('C2').value).toContain('PCCC');

    // Summary formula must cover all 23 slots (not truncate at slot 8)
    const summaryFormula = manifest.getCell('C2').value.formula;
    expect(summaryFormula).toContain('BR2'); // Item 9 description column
  });

  it('exports customs CSV without leaking customer session phone and neutralizes CSV formula injection', async () => {
    vi.spyOn(prisma.item, 'findMany').mockResolvedValue([
      {
        id: 'item-1',
        orderId: '33333333-3333-4333-8333-333333333333',
        itemPosition: 1,
        namaBarang: '=CMD|"/C calc"!A0',
        kategori: 'Makanan',
        brandInfo: '+1+1',
        jumlah: 2,
        satuan: 'pack',
        estimasiNilai: BigInt(50000),
        declaredValue: '3.20',
        approvedAt: new Date('2026-12-01T10:00:00Z'),
        createdAt: new Date('2026-12-01T09:00:00Z'),
        order: {
          id: '33333333-3333-4333-8333-333333333333',
          packageRef: 'SDR 1',
          shipperName: 'OVAN',
          shipperAddress: 'PATI',
          shipperPhone: '+82 10-9048-0107',
          consigneeName: 'BUDI',
          consigneeAddress: 'Seoul',
          consigneePhone: '010-1111-2222',
          session: { phoneNumber: '+628199999999' },
        },
      },
    ]);

    const csvRes = await generateManifestExport({ format: 'csv', template: 'customs' });
    const csvText = csvRes.buffer.toString('utf8');
    expect(csvText).toContain('HAWB,Package Ref No.,Goods Summary');
    expect(csvText).toContain('Shipper Name,Shipper Address,Consignee Name');
    expect(csvText).toContain('Item 1 Description');
    expect(csvText).toContain("'=CMD|");
    expect(csvText).toContain("'+1+1");
    expect(csvText).toContain('+82 10-9048-0107');
    expect(csvText).toContain('PACK');
    expect(csvText).not.toContain('+628199999999');

    const legacyRes = await generateManifestExport({ format: 'csv', template: 'legacy' });
    const legacyText = legacyRes.buffer.toString('utf8');
    expect(legacyText).toContain('No,Nama Barang,Kategori,Jumlah,Satuan,Estimasi Nilai (Rp),Status,Tanggal Disetujui');
    expect(legacyText).toContain("'=CMD|");
  });

  it('requires orderId on exported items, derives Goods Summary from exported approved items, and supports order_id filter', async () => {
    const findManySpy = vi.spyOn(prisma.item, 'findMany').mockResolvedValueOnce([
      {
        id: 'item-standalone',
        orderId: null,
        itemPosition: null,
        namaBarang: 'Dodol Garut',
        kategori: 'Makanan',
        brandInfo: null,
        jumlah: 3,
        satuan: 'box',
        estimasiNilai: BigInt(150000),
        declaredValue: null,
        approvedAt: new Date('2026-12-01T10:00:00Z'),
        createdAt: new Date('2026-12-01T09:00:00Z'),
        order: null,
      },
    ]);

    await expect(generateManifestExport({ format: 'xlsx' })).rejects.toThrow(
      'Tidak ada barang berstatus approved yang memiliki order untuk diekspor.'
    );
    expect(findManySpy).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: { status: 'approved', orderId: { not: null } },
      })
    );

    // stale order.itemSummary ignored in favor of exported approved items
    findManySpy.mockResolvedValueOnce([
      {
        id: 'item-1',
        orderId: '44444444-4444-4444-8444-444444444444',
        itemPosition: 1,
        namaBarang: 'KERIPIK',
        kategori: 'Makanan',
        brandInfo: null,
        jumlah: 1,
        satuan: 'pcs',
        estimasiNilai: BigInt(50000),
        declaredValue: '3.00',
        approvedAt: new Date('2026-12-01T10:00:00Z'),
        createdAt: new Date('2026-12-01T09:00:00Z'),
        order: {
          id: '44444444-4444-4444-8444-444444444444',
          packageRef: 'SDR 10',
          itemSummary: 'STALE TEXT, UNAPPROVED ITEM',
          shipperName: 'OVAN',
          consigneeName: 'BUDI',
        },
      },
    ]);

    const withOrderRes = await generateManifestExport({ format: 'csv' });
    expect(findManySpy).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: { status: 'approved', orderId: { not: null } },
      })
    );
    const csvText = withOrderRes.buffer.toString('utf8');
    expect(csvText).not.toContain('STALE TEXT');
    expect(csvText).toContain('KERIPIK');

    // order_id filter
    findManySpy.mockResolvedValueOnce([]);
    await expect(
      generateManifestExport({
        format: 'xlsx',
        order_id: '44444444-4444-4444-8444-444444444444',
      })
    ).rejects.toThrow('Tidak ada barang berstatus approved yang memiliki order untuk diekspor.');
    expect(findManySpy).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: { status: 'approved', orderId: '44444444-4444-4444-8444-444444444444' },
      })
    );
  });
});
