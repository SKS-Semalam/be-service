import { describe, it, expect, vi } from 'vitest';

const { toE164, toWhatsAppId, maskPhone } = require('../../src/utils/phone');
const { withRetry } = require('../../src/utils/retry');
const { mockChatResponse, mockPredictRisk } = require('../../src/services/ai.service');
const { isTransientDbError, withTransientDbRetry } = require('../../src/config/prisma');

describe('Phone utilities', () => {
  it('normalizes Meta phone without + to E.164', () => {
    expect(toE164('6281234561234')).toBe('+6281234561234');
    expect(toE164('+6281234561234')).toBe('+6281234561234');
  });

  it('throws on invalid phone numbers', () => {
    expect(() => toE164('')).toThrow();
    expect(() => toE164('123')).toThrow();
  });

  it('strips + for WhatsApp Cloud API', () => {
    expect(toWhatsAppId('+6281234561234')).toBe('6281234561234');
  });

  it('masks phone numbers for production logs', () => {
    expect(maskPhone('+6281234561234')).toBe('+62812*****1234');
  });
});

describe('Retry utility', () => {
  it('retries retryable errors and succeeds on subsequent attempt', async () => {
    const fn = vi
      .fn()
      .mockRejectedValueOnce(new Error('temporary'))
      .mockResolvedValueOnce('ok');

    const result = await withRetry(fn, { delaysMs: [1, 1], shouldRetry: () => true });
    expect(result).toBe('ok');
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it('stops immediately on non-retryable error', async () => {
    const fn = vi.fn().mockRejectedValueOnce(new Error('fatal'));
    await expect(
      withRetry(fn, { delaysMs: [1, 1], shouldRetry: () => false })
    ).rejects.toThrow('fatal');
    expect(fn).toHaveBeenCalledTimes(1);
  });
});

describe('AI Mock Responses (API_CONTRACT section 6 & 11)', () => {
  it('extracts complete item for "kimchi 3 pcs 450rb"', () => {
    const res = mockChatResponse({ message: 'mau kirim kimchi 3 pcs kira2 450rb' });
    expect(res.intent).toBe('order');
    expect(res.missing_fields).toEqual([]);
    expect(res.extracted_items).toHaveLength(1);
    expect(res.extracted_items[0]).toMatchObject({
      jumlah: 3,
      satuan: 'pcs',
      estimasi_nilai: 450000,
    });
  });

  it('returns missing_fields for incomplete message "mau kirim baju"', () => {
    const res = mockChatResponse({ message: 'mau kirim baju' });
    expect(res.intent).toBe('order');
    expect(res.extracted_items).toEqual([]);
    expect(res.missing_fields).toContain('jumlah');
    expect(res.missing_fields).toContain('estimasi_nilai');
  });

  it('rejects out_of_context message politely', () => {
    const res = mockChatResponse({ message: 'bagaimana resep rendang?' });
    expect(res.intent).toBe('out_of_context');
    expect(res.extracted_items).toEqual([]);
  });

  it('flags lithium battery as high risk', () => {
    const risk = mockPredictRisk({ nama_barang: 'Power bank lithium 20000mAh', kategori: 'Elektronik' });
    expect(risk.risk_level).toBe('high');
    expect(risk.is_dangerous).toBe(true);
  });
});

describe('Transient DB resilience helpers', () => {
  it('identifies transient Prisma errors (P1001, P1017, PrismaClientInitializationError) vs P2002', () => {
    expect(isTransientDbError({ code: 'P1001' })).toBe(true);
    expect(isTransientDbError({ code: 'P1017' })).toBe(true);
    expect(isTransientDbError({ name: 'PrismaClientInitializationError' })).toBe(true);
    expect(isTransientDbError({ code: 'P2002' })).toBe(false);
    expect(isTransientDbError(null)).toBe(false);
  });

  it('retries transient P1001 errors and stops immediately on P2002', async () => {
    const p1001 = Object.assign(new Error('DB unreachable'), { code: 'P1001' });
    const okFn = vi.fn().mockRejectedValueOnce(p1001).mockResolvedValueOnce('connected');
    await expect(withTransientDbRetry(okFn, [1])).resolves.toBe('connected');
    expect(okFn).toHaveBeenCalledTimes(2);

    const p2002 = Object.assign(new Error('Duplicate'), { code: 'P2002' });
    const failFn = vi.fn().mockRejectedValueOnce(p2002);
    await expect(withTransientDbRetry(failFn, [1])).rejects.toThrow('Duplicate');
    expect(failFn).toHaveBeenCalledTimes(1);
  });
});
