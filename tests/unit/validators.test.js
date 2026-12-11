import { describe, it, expect } from 'vitest';

const {
  DEFAULT_ITEM_KATEGORI,
  DEFAULT_ITEM_JUMLAH,
  DEFAULT_ITEM_SATUAN,
  DEFAULT_ITEM_ESTIMASI_NILAI,
  itemBodySchema,
  updateItemBodySchema,
} = require('../../src/validators/items.validator');
const { orderItemInputSchema } = require('../../src/validators/orders.validator');

describe('Item & Order Item Validator Defaults', () => {
  it('applies defaults when only nama_barang is supplied on itemBodySchema', () => {
    const parsed = itemBodySchema.parse({ nama_barang: 'Indomie Goreng' });
    expect(DEFAULT_ITEM_JUMLAH).toBe(0);
    expect(parsed).toEqual({
      nama_barang: 'Indomie Goreng',
      kategori: DEFAULT_ITEM_KATEGORI,
      jumlah: DEFAULT_ITEM_JUMLAH,
      satuan: DEFAULT_ITEM_SATUAN,
      estimasi_nilai: DEFAULT_ITEM_ESTIMASI_NILAI,
    });
  });

  it('applies defaults for null and blank strings on itemBodySchema and orderItemInputSchema', () => {
    const payload = {
      nama_barang: 'Keripik Tempe',
      kategori: '   ',
      jumlah: null,
      satuan: '',
      estimasi_nilai: null,
    };

    const manualParsed = itemBodySchema.parse(payload);
    expect(manualParsed).toMatchObject({
      nama_barang: 'Keripik Tempe',
      kategori: 'Umum',
      jumlah: 0,
      satuan: 'pcs',
      estimasi_nilai: 0,
    });

    const orderItemParsed = orderItemInputSchema.parse(payload);
    expect(orderItemParsed).toMatchObject({
      nama_barang: 'Keripik Tempe',
      kategori: 'Umum',
      jumlah: 0,
      satuan: 'pcs',
      estimasi_nilai: 0,
    });
  });

  it('normalizes explicit satuan casing and keeps explicit values intact', () => {
    const parsed = itemBodySchema.parse({
      nama_barang: 'Sambal Botol',
      kategori: 'Makanan',
      jumlah: 4,
      satuan: '  BTL ',
      estimasi_nilai: 80000,
    });

    expect(parsed).toMatchObject({
      nama_barang: 'Sambal Botol',
      kategori: 'Makanan',
      jumlah: 4,
      satuan: 'btl',
      estimasi_nilai: 80000,
    });
  });

  it('allows jumlah = 0 on create/update schemas while rejecting negative or decimal values', () => {
    expect(itemBodySchema.parse({ nama_barang: 'Baju', jumlah: 0 }).jumlah).toBe(0);
    expect(orderItemInputSchema.parse({ nama_barang: 'Baju', jumlah: 0 }).jumlah).toBe(0);
    expect(updateItemBodySchema.parse({ jumlah: 0 }).jumlah).toBe(0);

    expect(() => itemBodySchema.parse({ nama_barang: 'Baju', kategori: 'a' })).toThrow();
    expect(() => itemBodySchema.parse({ nama_barang: 'Baju', jumlah: -1 })).toThrow();
    expect(() => itemBodySchema.parse({ nama_barang: 'Baju', jumlah: 1.5 })).toThrow();
    expect(() => itemBodySchema.parse({ nama_barang: 'Baju', satuan: 'karung' })).toThrow();
    expect(() => itemBodySchema.parse({ nama_barang: 'Baju', estimasi_nilai: -100 })).toThrow();

    expect(() => orderItemInputSchema.parse({ nama_barang: 'Baju', jumlah: -2 })).toThrow();
    expect(() => orderItemInputSchema.parse({ nama_barang: 'Baju', jumlah: 2.5 })).toThrow();
    expect(() => orderItemInputSchema.parse({ nama_barang: 'Baju', satuan: 'karung' })).toThrow();
    expect(() => orderItemInputSchema.parse({ nama_barang: 'Baju', estimasi_nilai: -1 })).toThrow();

    expect(() => updateItemBodySchema.parse({ jumlah: -1 })).toThrow();
    expect(() => updateItemBodySchema.parse({ jumlah: 1.5 })).toThrow();
  });

  it('does NOT inject defaults on updateItemBodySchema during partial updates', () => {
    const parsed = updateItemBodySchema.parse({ catatan_admin: 'OK' });
    expect(parsed).toEqual({ catatan_admin: 'OK' });
    expect(parsed).not.toHaveProperty('kategori');
    expect(parsed).not.toHaveProperty('jumlah');
    expect(parsed).not.toHaveProperty('satuan');
    expect(parsed).not.toHaveProperty('estimasi_nilai');
  });

  it('rejects empty body or null non-nullable fields on updateItemBodySchema', () => {
    expect(() => updateItemBodySchema.parse({})).toThrow();
    expect(() => updateItemBodySchema.parse({ jumlah: null })).toThrow();
    expect(() => updateItemBodySchema.parse({ satuan: null })).toThrow();
    expect(() => updateItemBodySchema.parse({ kategori: null })).toThrow();
    expect(() => updateItemBodySchema.parse({ estimasi_nilai: null })).toThrow();
  });
});
