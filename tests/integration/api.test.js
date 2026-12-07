import { describe, it, expect, vi, beforeEach } from 'vitest';
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const request = require('supertest');

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-jwt-secret-key';
process.env.WHATSAPP_VERIFY_TOKEN = 'test-verify-token';
process.env.WHATSAPP_APP_SECRET = 'test-app-secret';
process.env.AI_MOCK_MODE = 'true';
process.env.ADMIN_WHATSAPP_NUMBER = '+628111111111';

const { prisma } = require('../../src/config/prisma');
const { createApp } = require('../../src/app');
const { processIncomingMessage } = require('../../src/services/whatsapp.service');

const app = createApp();

function makeAuthToken() {
  return jwt.sign({ username: 'admin' }, process.env.JWT_SECRET, {
    subject: '11111111-1111-4111-8111-111111111111',
    expiresIn: 3600,
  });
}

function signWebhookPayload(payloadObj) {
  const raw = JSON.stringify(payloadObj);
  const sig = crypto
    .createHmac('sha256', process.env.WHATSAPP_APP_SECRET)
    .update(raw)
    .digest('hex');
  return { raw, sig: `sha256=${sig}` };
}

describe('GO Saudagar Back-End API Integration & Contract Tests', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('GET /api/v1/health?ping=true returns ok without hitting DB', async () => {
    const res = await request(app).get('/api/v1/health?ping=true');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
    expect(res.body.db).toBe('ok');
    expect(res.headers['x-request-id']).toBeDefined();
  });

  it('CORS allows configured origin and same-host Swagger UI, and returns 403 FORBIDDEN for unknown origin', async () => {
    const allowed = await request(app)
      .get('/api/v1/health?ping=true')
      .set('Origin', 'http://localhost:5173');
    expect(allowed.status).toBe(200);
    expect(allowed.headers['access-control-allow-origin']).toBe('http://localhost:5173');

    const sameHost = await request(app)
      .get('/api/v1/health?ping=true')
      .set('Host', 'localhost:3000')
      .set('Origin', 'http://localhost:3000');
    expect(sameHost.status).toBe(200);

    const blocked = await request(app)
      .get('/api/v1/health?ping=true')
      .set('Origin', 'https://evil.example.com');
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe('FORBIDDEN');
  });

  it('POST /api/v1/auth/login returns JWT on valid credentials and 401 on invalid', async () => {
    const hash = await bcrypt.hash('password123', 4);
    vi.spyOn(prisma.adminUser, 'findUnique').mockResolvedValue({
      id: '11111111-1111-4111-8111-111111111111',
      username: 'admin',
      passwordHash: hash,
      isActive: true,
    });
    vi.spyOn(prisma.adminUser, 'update').mockResolvedValue({});

    const okRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ username: 'admin', password: 'password123' });

    expect(okRes.status).toBe(200);
    expect(okRes.body.access_token).toBeTypeOf('string');
    expect(okRes.body.token_type).toBe('Bearer');

    const badRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ username: 'admin', password: 'wrong' });

    expect(badRes.status).toBe(401);
    expect(badRes.body.error.code).toBe('INVALID_CREDENTIALS');
  });

  it('Case 10: POST /api/v1/items rejects negative estimasi_nilai and unknown fields with 422 VALIDATION_ERROR', async () => {
    const token = makeAuthToken();
    const res = await request(app)
      .post('/api/v1/items')
      .set('Authorization', `Bearer ${token}`)
      .send({
        nama_barang: 'Dodol Garut',
        kategori: 'Makanan',
        jumlah: 5,
        satuan: 'box',
        estimasi_nilai: -100,
      });

    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.details[0].field).toBe('estimasi_nilai');
  });

  it('POST /api/v1/items creates manual item with ML risk prediction', async () => {
    const token = makeAuthToken();
    const now = new Date();
    vi.spyOn(prisma.item, 'create').mockResolvedValue({
      id: '22222222-2222-4222-8222-222222222222',
      orderId: null,
      namaBarang: 'Dodol Garut',
      kategori: 'Makanan',
      jumlah: 5,
      satuan: 'box',
      estimasiNilai: BigInt(250000),
      negaraTujuan: null,
      catatanAdmin: 'Titipan Bu Rina',
      riskLevel: 'low',
      riskScore: '0.080',
      riskReason: 'Kategori barang umum dengan risiko rendah.',
      riskModelVersion: 'mock-rf-v1',
      isDangerous: false,
      status: 'pending',
      source: 'manual',
      originalMessage: null,
      approvedAt: null,
      createdAt: now,
      updatedAt: now,
    });

    const res = await request(app)
      .post('/api/v1/items')
      .set('Authorization', `Bearer ${token}`)
      .send({
        nama_barang: 'Dodol Garut',
        kategori: 'Makanan',
        jumlah: 5,
        satuan: 'box',
        estimasi_nilai: 250000,
        catatan_admin: 'Titipan Bu Rina',
      });

    expect(res.status).toBe(201);
    expect(res.body.data.estimasi_nilai).toBe(250000);
    expect(res.body.data.risk_level).toBe('low');
    expect(res.body.data.source).toBe('manual');
  });

  it('Case 8: POST /api/v1/items/:id/approve requires confirm_high_risk for high-risk items', async () => {
    const token = makeAuthToken();
    const itemId = '33333333-3333-4333-8333-333333333333';
    const now = new Date();

    const pendingItem = {
      id: itemId,
      orderId: null,
      namaBarang: 'Power bank lithium',
      kategori: 'Elektronik',
      jumlah: 1,
      satuan: 'pcs',
      estimasiNilai: BigInt(300000),
      riskLevel: 'high',
      riskScore: '0.920',
      isDangerous: true,
      status: 'pending',
      source: 'whatsapp',
      createdAt: now,
      updatedAt: now,
      approvedAt: null,
    };

    vi.spyOn(prisma.item, 'findUnique')
      .mockResolvedValueOnce(pendingItem)
      .mockResolvedValueOnce(pendingItem)
      .mockResolvedValueOnce({
        ...pendingItem,
        status: 'approved',
        approvedAt: now,
      });

    const blocked = await request(app)
      .post(`/api/v1/items/${itemId}/approve`)
      .set('Authorization', `Bearer ${token}`)
      .send({});

    expect(blocked.status).toBe(409);
    expect(blocked.body.error.code).toBe('HIGH_RISK_CONFIRMATION_REQUIRED');

    vi.spyOn(prisma.item, 'updateMany').mockResolvedValue({ count: 1 });

    const confirmed = await request(app)
      .post(`/api/v1/items/${itemId}/approve`)
      .set('Authorization', `Bearer ${token}`)
      .send({ confirm_high_risk: true });

    expect(confirmed.status).toBe(200);
    expect(confirmed.body.data.status).toBe('approved');
  });

  it('Case 9: GET /api/v1/export returns 404 NO_APPROVED_ITEMS when empty, and CSV when populated', async () => {
    const token = makeAuthToken();
    vi.spyOn(prisma.item, 'findMany').mockResolvedValueOnce([]);

    const emptyRes = await request(app)
      .get('/api/v1/export?format=csv')
      .set('Authorization', `Bearer ${token}`);

    expect(emptyRes.status).toBe(404);
    expect(emptyRes.body.error.code).toBe('NO_APPROVED_ITEMS');

    vi.spyOn(prisma.item, 'findMany').mockResolvedValueOnce([
      {
        namaBarang: 'Kimchi 1kg',
        kategori: 'Makanan',
        jumlah: 3,
        satuan: 'pcs',
        estimasiNilai: BigInt(450000),
        approvedAt: new Date('2026-12-01T10:00:00Z'),
      },
    ]);

    const csvRes = await request(app)
      .get('/api/v1/export?format=csv')
      .set('Authorization', `Bearer ${token}`);

    expect(csvRes.status).toBe(200);
    expect(csvRes.headers['content-type']).toContain('text/csv');
    expect(csvRes.text).toContain('Kimchi 1kg');
    expect(csvRes.text).not.toContain('+62');
  });

  it('GET /webhook/whatsapp verifies Meta hub.challenge', async () => {
    const ok = await request(app)
      .get('/webhook/whatsapp')
      .query({
        'hub.mode': 'subscribe',
        'hub.verify_token': 'test-verify-token',
        'hub.challenge': 'challenge-123',
      });
    expect(ok.status).toBe(200);
    expect(ok.text).toBe('challenge-123');

    const bad = await request(app)
      .get('/webhook/whatsapp')
      .query({ 'hub.mode': 'subscribe', 'hub.verify_token': 'wrong', 'hub.challenge': '123' });
    expect(bad.status).toBe(403);
  });

  it('Case 6: POST /webhook/whatsapp enforces HMAC signature and wamid idempotency', async () => {
    const payload = {
      object: 'whatsapp_business_account',
      entry: [
        {
          changes: [
            {
              value: {
                messages: [
                  {
                    id: 'wamid.duplicate-test-1',
                    from: '6281234561234',
                    type: 'text',
                    text: { body: 'halo' },
                  },
                ],
              },
            },
          ],
        },
      ],
    };

    const { raw, sig } = signWebhookPayload(payload);

    // Invalid signature -> 403
    const badSig = await request(app)
      .post('/webhook/whatsapp')
      .set('Content-Type', 'application/json')
      .set('X-Hub-Signature-256', 'sha256=deadbeef')
      .send(raw);
    expect(badSig.status).toBe(403);

    // Duplicate wamid -> queued: 0
    vi.spyOn(prisma.session, 'upsert').mockResolvedValue({
      id: '44444444-4444-4444-8444-444444444444',
      phoneNumber: '+6281234561234',
      partialItems: [],
    });
    const dupErr = new Error('Unique constraint');
    dupErr.code = 'P2002';
    vi.spyOn(prisma.chatMessage, 'create').mockRejectedValueOnce(dupErr);

    const dupRes = await request(app)
      .post('/webhook/whatsapp')
      .set('Content-Type', 'application/json')
      .set('X-Hub-Signature-256', sig)
      .send(raw);

    expect(dupRes.status).toBe(200);
    expect(dupRes.body.queued).toBe(0);
  });

  it('Case 1 & 2: processIncomingMessage saves complete items and holds incomplete items in partial_items', async () => {
    const session = {
      id: '55555555-5555-4555-8555-555555555555',
      phoneNumber: '+6281234561234',
      partialItems: [],
    };

    vi.spyOn(prisma.chatMessage, 'findMany').mockResolvedValue([]);
    vi.spyOn(prisma.chatMessage, 'update').mockResolvedValue({});
    vi.spyOn(prisma.aiInferenceLog, 'create').mockResolvedValue({});
    const sessionUpdateSpy = vi.spyOn(prisma.session, 'update').mockResolvedValue(session);
    const itemCreateSpy = vi.spyOn(prisma.item, 'create').mockResolvedValue({
      namaBarang: 'kimchi',
      jumlah: 3,
      satuan: 'pcs',
      estimasiNilai: BigInt(450000),
    });
    vi.spyOn(prisma.order, 'findFirst').mockResolvedValue({ id: '66666666-6666-4666-8666-666666666666' });
    vi.spyOn(prisma.chatMessage, 'create').mockResolvedValue({});

    // Case 2: Incomplete message -> does NOT create item, stores partialItems
    await processIncomingMessage({
      session,
      chatMessage: { id: 'msg-1', text: 'mau kirim baju' },
      msg: { type: 'text' },
      requestId: 'req-1',
    });
    expect(itemCreateSpy).not.toHaveBeenCalled();
    expect(sessionUpdateSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ partialItems: expect.any(Array) }),
      })
    );

    // Case 1: Complete message -> creates item with status pending & source whatsapp
    await processIncomingMessage({
      session,
      chatMessage: { id: 'msg-2', text: 'mau kirim kimchi 3 pcs kira2 450rb' },
      msg: { type: 'text' },
      requestId: 'req-2',
    });
    expect(itemCreateSpy).toHaveBeenCalledTimes(1);
    expect(itemCreateSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: 'pending',
          source: 'whatsapp',
          jumlah: 3,
          estimasiNilai: BigInt(450000),
        }),
      })
    );
  });
});
