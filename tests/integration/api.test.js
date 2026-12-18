import { describe, it, expect, vi, beforeEach } from 'vitest';
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const request = require('supertest');

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-jwt-secret-key';
process.env.INTERNAL_API_KEY = 'test-internal-api-key';
process.env.WHATSAPP_VERIFY_TOKEN = 'test-verify-token';
process.env.WHATSAPP_APP_SECRET = 'test-app-secret';
process.env.AI_MOCK_MODE = 'true';
process.env.ADMIN_WHATSAPP_NUMBER = '+628111111111';

const { prisma } = require('../../src/config/prisma');
const { env } = require('../../src/config/env');
const { createApp } = require('../../src/app');
const { processIncomingMessage } = require('../../src/services/whatsapp.service');
const whatsappService = require('../../src/services/whatsapp.service');
const authService = require('../../src/services/auth.service');

const app = createApp();

function makeAuthToken(overrides = {}) {
  return jwt.sign({ username: 'admin', tv: overrides.tv ?? 0 }, process.env.JWT_SECRET, {
    subject: overrides.sub || '11111111-1111-4111-8111-111111111111',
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
    delete process.env.ADMIN_RECOVERY_KEY;
    env.adminRecoveryKey = '';
    vi.spyOn(prisma.adminUser, 'findUnique').mockResolvedValue({
      id: '11111111-1111-4111-8111-111111111111',
      username: 'admin',
      isActive: true,
      tokenVersion: 0,
    });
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
        orderId: '66666666-6666-4666-8666-666666666666',
        namaBarang: 'Kimchi 1kg',
        kategori: 'Makanan',
        jumlah: 3,
        satuan: 'pcs',
        estimasiNilai: BigInt(450000),
        approvedAt: new Date('2026-12-01T10:00:00Z'),
        order: {
          id: '66666666-6666-4666-8666-666666666666',
          packageRef: 'SDR 1',
        },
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
    const itemCreateSpy = vi
      .spyOn(prisma.item, 'create')
      .mockResolvedValueOnce({
        namaBarang: 'kimchi',
        jumlah: 3,
        satuan: 'pcs',
        estimasiNilai: BigInt(450000),
      })
      .mockResolvedValueOnce({
        namaBarang: 'kerupuk',
        jumlah: 2,
        satuan: 'pack',
        estimasiNilai: BigInt(50000),
      });
    vi.spyOn(prisma.order, 'findFirst').mockResolvedValue({ id: '66666666-6666-4666-8666-666666666666' });
    vi.spyOn(prisma.item, 'findMany').mockResolvedValue([{ namaBarang: 'kimchi' }]);
    const orderUpdateSpy = vi.spyOn(prisma.order, 'update').mockResolvedValue({});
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

    // Case 1: Complete message -> creates item with status pending & source whatsapp and syncs itemSummary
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
    expect(orderUpdateSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: '66666666-6666-4666-8666-666666666666' },
        data: { itemSummary: 'kimchi' },
      })
    );

    // Regression: WhatsApp supports expanded satuan 'pack'
    await processIncomingMessage({
      session,
      chatMessage: { id: 'msg-3', text: 'mau kirim kerupuk 2 pack kira2 50rb' },
      msg: { type: 'text' },
      requestId: 'req-3',
    });
    expect(itemCreateSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          satuan: 'pack',
          negaraTujuan: null,
        }),
      })
    );
  });

  it('POST /api/v1/orders with X-Internal-Key creates order + nested items atomically and supports idempotency', async () => {
    const now = new Date('2026-12-10T10:00:00Z');
    const orderId = '77777777-7777-4777-8777-777777777777';

    const createdOrderRecord = {
      id: orderId,
      sessionId: null,
      externalSessionId: 'fastapi-sess-001',
      idempotencyKey: 'idem-001',
      status: 'open',
      packageRef: 'SDR 1',
      hawb: null,
      grossWeightKg: '2.50',
      currency: 'USD',
      itemSummary: 'KERIPIK, BUMBU RACIK',
      notes: null,
      createdAt: now,
      updatedAt: now,
      shipper: {
        name: 'OVAN',
        address: 'PATI',
        phone: null,
      },
      consignee: {
        name: 'GUNAWAN RESTU FERNANDA',
        address: 'Seoul, South Korea',
        phone: '010 2193 9398',
        postalCode: '31919',
        koreanName: null,
        koreanAddress: null,
        pccc: 'P230005391411',
      },
      customsMetadata: {
        ecommerceType: 'C',
        forwarderCode: null,
        accountCode: null,
        productUrl: null,
        overseasSellerCode: null,
        overseasSellerName: null,
        purchasingAgentCode: null,
        purchasingAgentName: null,
        marketplaceCode: null,
        marketplaceName: null,
        externalOrderNumber: null,
      },
      chatMessages: [
        {
          id: 'msg-101',
          orderId,
          sessionId: null,
          direction: 'in',
          senderRole: 'customer',
          messageType: 'text',
          text: 'Pengirim Ovan, penerima Gunawan, keripik 5 pcs, bumbu racik 1 pack',
          wamid: 'wamid.order-1',
          intent: 'order',
          metadata: { extracted_items_count: 2 },
          sentAt: now,
          createdAt: now,
        },
      ],
      items: [
        {
          id: '88888888-8888-4888-8888-888888888881',
          orderId,
          itemPosition: 1,
          namaBarang: 'KERIPIK',
          kategori: 'Makanan',
          brandInfo: null,
          jumlah: 5,
          satuan: 'pcs',
          estimasiNilai: BigInt(140000),
          declaredValue: '8.80',
          negaraTujuan: 'KR',
          catatanAdmin: null,
          riskLevel: 'low',
          riskScore: '0.100',
          riskReason: 'Pre-scored by FastAPI',
          riskModelVersion: 'rf-v2',
          isDangerous: false,
          status: 'pending',
          source: 'ai_api',
          originalMessage: null,
          approvedAt: null,
          createdAt: now,
          updatedAt: now,
        },
        {
          id: '88888888-8888-4888-8888-888888888882',
          orderId,
          itemPosition: 2,
          namaBarang: 'BUMBU RACIK',
          kategori: 'Makanan',
          brandInfo: null,
          jumlah: 1,
          satuan: 'pack',
          estimasiNilai: BigInt(25000),
          declaredValue: '1.60',
          negaraTujuan: 'KR',
          catatanAdmin: null,
          riskLevel: 'low',
          riskScore: '0.080',
          riskReason: 'Kategori barang umum dengan risiko rendah.',
          riskModelVersion: 'mock-rf-v1',
          isDangerous: false,
          status: 'pending',
          source: 'ai_api',
          originalMessage: null,
          approvedAt: null,
          createdAt: now,
          updatedAt: now,
        },
      ],
    };

    const orderCreateMock = vi.fn().mockResolvedValue(createdOrderRecord);
    vi.spyOn(prisma.order, 'findUnique').mockResolvedValueOnce(null);
    vi.spyOn(prisma, '$transaction').mockImplementationOnce(async (cb) => {
      const tx = {
        order: { create: orderCreateMock },
        item: { create: vi.fn(), findMany: vi.fn().mockResolvedValue([]) },
      };
      return cb(tx);
    });

    const createRes = await request(app)
      .post('/api/v1/orders')
      .set('X-Internal-Key', 'test-internal-api-key')
      .send({
        external_session_id: 'fastapi-sess-001',
        idempotency_key: 'idem-001',
        package_ref: 'SDR 1',
        gross_weight_kg: 2.5,
        currency: 'USD',
        shipper_name: 'OVAN',
        shipper_address: 'PATI',
        consignee_name: 'GUNAWAN RESTU FERNANDA',
        consignee_address: 'Seoul, South Korea',
        consignee_phone: '010 2193 9398',
        consignee_postal_code: '31919',
        pccc: 'P230005391411',
        ecommerce_type: 'C',
        chat_messages: [
          {
            direction: 'in',
            sender_role: 'customer',
            message_type: 'text',
            text: 'Pengirim Ovan, penerima Gunawan, keripik 5 pcs, bumbu racik 1 pack',
            wamid: 'wamid.order-1',
            intent: 'order',
            metadata: { extracted_items_count: 2 },
            sent_at: '2026-12-10T10:00:00Z',
          },
        ],
        items: [
          {
            nama_barang: 'KERIPIK',
            kategori: 'Makanan',
            jumlah: 5,
            satuan: 'pcs',
            estimasi_nilai: 140000,
            declared_value: 8.8,
            negara_tujuan: 'KR',
            risk_level: 'low',
            risk_score: 0.1,
            risk_reason: 'Pre-scored by FastAPI',
            risk_model_version: 'rf-v2',
          },
          {
            nama_barang: 'BUMBU RACIK',
            kategori: 'Makanan',
            jumlah: 1,
            satuan: 'PACK',
            estimasi_nilai: 25000,
            declared_value: 1.6,
            negara_tujuan: 'KR',
          },
        ],
      });

    expect(createRes.status).toBe(201);
    expect(createRes.headers.location).toBe(`/api/v1/orders/${orderId}`);
    expect(createRes.body.data.item_summary).toBe('KERIPIK, BUMBU RACIK');
    expect(createRes.body.data.shipper_name).toBe('OVAN');
    expect(createRes.body.data.consignee_name).toBe('GUNAWAN RESTU FERNANDA');
    expect(createRes.body.data.pccc).toBe('P230005391411');
    expect(createRes.body.data.chat_message_count).toBe(1);
    expect(createRes.body.data.raw_whatsapp_message).toContain('Pengirim Ovan');
    expect(createRes.body.data.chat_messages[0]).toMatchObject({
      direction: 'in',
      sender_role: 'customer',
      message_type: 'text',
      wamid: 'wamid.order-1',
    });
    expect(orderCreateMock).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          shipper: { create: { name: 'OVAN', address: 'PATI' } },
          consignee: {
            create: expect.objectContaining({
              name: 'GUNAWAN RESTU FERNANDA',
              pccc: 'P230005391411',
            }),
          },
          customsMetadata: { create: { ecommerceType: 'C' } },
          chatMessages: { create: expect.any(Array) },
        }),
      })
    );
    expect(createRes.body.data.total_quantity).toBe(6);
    expect(createRes.body.data.total_item_count).toBe(2);
    expect(createRes.body.data.items[0].source).toBe('ai_api');
    expect(createRes.body.data.items[1].satuan).toBe('pack');

    // Idempotent replay -> 200 without creating duplicate
    vi.spyOn(prisma.order, 'findUnique').mockResolvedValueOnce(createdOrderRecord);
    const replayRes = await request(app)
      .post('/api/v1/orders')
      .set('X-Internal-Key', 'test-internal-api-key')
      .send({
        idempotency_key: 'idem-001',
        shipper_name: 'OVAN',
        items: [],
      });
    expect(replayRes.status).toBe(200);
    expect(replayRes.body.data.id).toBe(orderId);
  });

  it('POST /api/v1/orders enforces auth and strict Zod validation', async () => {
    const noAuth = await request(app).post('/api/v1/orders').send({ shipper_name: 'OVAN' });
    expect(noAuth.status).toBe(401);

    const badKey = await request(app)
      .post('/api/v1/orders')
      .set('X-Internal-Key', 'wrong-key')
      .send({ shipper_name: 'OVAN' });
    expect(badKey.status).toBe(403);

    const badBody = await request(app)
      .post('/api/v1/orders')
      .set('X-Internal-Key', 'test-internal-api-key')
      .send({ gross_weight_kg: -5, ecommerce_type: 'INVALID' });
    expect(badBody.status).toBe(422);
    expect(badBody.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('supports GET/PATCH /api/v1/orders/:id, POST /api/v1/orders/:id/items, and POST /api/v1/items with order_id', async () => {
    const orderId = '99999999-9999-4999-8999-999999999999';
    const now = new Date('2026-12-10T10:00:00Z');
    const baseOrder = {
      id: orderId,
      sessionId: null,
      externalSessionId: 'fastapi-sess-002',
      idempotencyKey: null,
      status: 'open',
      packageRef: 'SDR 2',
      hawb: null,
      grossWeightKg: '1.20',
      currency: 'USD',
      itemSummary: 'SHAMPO BAYAM',
      shipperName: 'OVAN',
      shipperAddress: 'PATI',
      shipperPhone: null,
      consigneeName: 'GUNAWAN',
      consigneeAddress: 'Seoul',
      consigneePhone: '010 2193 9398',
      consigneePostalCode: '31919',
      consigneeKoreanName: null,
      consigneeKoreanAddress: null,
      pccc: 'P130506691412',
      ecommerceType: 'C',
      forwarderCode: null,
      accountCode: null,
      productUrl: null,
      overseasSellerCode: null,
      overseasSellerName: null,
      purchasingAgentCode: null,
      purchasingAgentName: null,
      marketplaceCode: null,
      marketplaceName: null,
      externalOrderNumber: null,
      notes: null,
      createdAt: now,
      updatedAt: now,
      items: [
        {
          id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
          orderId,
          itemPosition: 1,
          namaBarang: 'SHAMPO BAYAM',
          kategori: 'Kosmetik',
          brandInfo: null,
          jumlah: 1,
          satuan: 'btl',
          estimasiNilai: BigInt(120000),
          declaredValue: '7.50',
          negaraTujuan: 'KR',
          catatanAdmin: null,
          riskLevel: 'medium',
          riskScore: '0.520',
          riskReason: 'Kosmetik',
          riskModelVersion: 'mock-rf-v1',
          isDangerous: false,
          status: 'pending',
          source: 'ai_api',
          originalMessage: null,
          approvedAt: null,
          createdAt: now,
          updatedAt: now,
        },
      ],
    };

    vi.spyOn(prisma.order, 'findUnique').mockResolvedValueOnce(baseOrder);
    const getRes = await request(app)
      .get(`/api/v1/orders/${orderId}`)
      .set('X-Internal-Key', 'test-internal-api-key');
    expect(getRes.status).toBe(200);
    expect(getRes.body.data.package_ref).toBe('SDR 2');

    vi.spyOn(prisma.order, 'findUnique').mockResolvedValueOnce(baseOrder);
    vi.spyOn(prisma.order, 'update').mockResolvedValueOnce({
      ...baseOrder,
      hawb: 'HAWB-999',
    });
    const patchRes = await request(app)
      .patch(`/api/v1/orders/${orderId}`)
      .set('X-Internal-Key', 'test-internal-api-key')
      .send({ hawb: 'HAWB-999' });
    expect(patchRes.status).toBe(200);
    expect(patchRes.body.data.hawb).toBe('HAWB-999');

    // POST /api/v1/orders/:id/items appends item with next item_position & refreshes item_summary
    const updatedOrder = {
      ...baseOrder,
      itemSummary: 'SHAMPO BAYAM, MINYAK URUT',
      items: [
        ...baseOrder.items,
        {
          ...baseOrder.items[0],
          id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2',
          itemPosition: 2,
          namaBarang: 'MINYAK URUT',
          jumlah: 5,
          satuan: 'pcs',
          declaredValue: '12.67',
        },
      ],
    };
    vi.spyOn(prisma.order, 'findUnique')
      .mockResolvedValueOnce(baseOrder)
      .mockResolvedValueOnce(updatedOrder);
    vi.spyOn(prisma, '$transaction').mockImplementationOnce(async (cb) => {
      const tx = {
        item: {
          aggregate: vi.fn().mockResolvedValue({ _max: { itemPosition: 1 } }),
          create: vi.fn().mockResolvedValue(updatedOrder.items[1]),
          findMany: vi.fn().mockResolvedValue([{ namaBarang: 'SHAMPO BAYAM' }, { namaBarang: 'MINYAK URUT' }]),
        },
        order: { update: vi.fn().mockResolvedValue(updatedOrder) },
      };
      return cb(tx);
    });

    const appendRes = await request(app)
      .post(`/api/v1/orders/${orderId}/items`)
      .set('X-Internal-Key', 'test-internal-api-key')
      .send({
        nama_barang: 'MINYAK URUT',
        kategori: 'Umum',
        jumlah: 5,
        satuan: 'pcs',
        estimasi_nilai: 200000,
        declared_value: 12.67,
      });
    expect(appendRes.status).toBe(201);
    expect(appendRes.body.data.item_summary).toBe('SHAMPO BAYAM, MINYAK URUT');
    expect(appendRes.body.data.items).toHaveLength(2);

    // POST /api/v1/items with X-Internal-Key & order_id
    vi.spyOn(prisma.order, 'findUnique').mockResolvedValueOnce({ id: orderId });
    vi.spyOn(prisma.item, 'create').mockResolvedValueOnce({
      ...updatedOrder.items[1],
      itemPosition: 3,
      namaBarang: 'KERUPUK',
      satuan: 'pack',
    });
    vi.spyOn(prisma.item, 'findMany').mockResolvedValueOnce([
      { namaBarang: 'SHAMPO BAYAM' },
      { namaBarang: 'MINYAK URUT' },
      { namaBarang: 'KERUPUK' },
    ]);
    vi.spyOn(prisma.order, 'update').mockResolvedValueOnce({});

    const itemRes = await request(app)
      .post('/api/v1/items')
      .set('X-Internal-Key', 'test-internal-api-key')
      .send({
        order_id: orderId,
        nama_barang: 'KERUPUK',
        kategori: 'Makanan',
        jumlah: 2,
        satuan: 'pack',
        estimasi_nilai: 50000,
        declared_value: 3.1,
      });
    expect(itemRes.status).toBe(201);
    expect(itemRes.body.data.source).toBe('ai_api');
    expect(itemRes.body.data.declared_value).toBe(12.67);
  });

  it('rejects X-Internal-Key on admin-only routes (approve & export)', async () => {
    const approveRes = await request(app)
      .post('/api/v1/items/33333333-3333-4333-8333-333333333333/approve')
      .set('X-Internal-Key', 'test-internal-api-key')
      .send({ confirm_high_risk: true });
    expect(approveRes.status).toBe(401);

    const exportRes = await request(app)
      .get('/api/v1/export')
      .set('X-Internal-Key', 'test-internal-api-key');
    expect(exportRes.status).toBe(401);
  });

  it('Regression: sanitizes invalid X-Request-Id and rejects invalid export date ranges', async () => {
    const token = makeAuthToken();

    const invalidReqId = await request(app)
      .get('/api/v1/health?ping=true')
      .set('X-Request-Id', 'bad id with spaces and way too long '.repeat(3));
    expect(invalidReqId.status).toBe(200);
    expect(invalidReqId.headers['x-request-id']).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
    );

    const invalidCalendar = await request(app)
      .get('/api/v1/export?from=2026-02-31')
      .set('Authorization', `Bearer ${token}`);
    expect(invalidCalendar.status).toBe(422);
    expect(invalidCalendar.body.error.code).toBe('VALIDATION_ERROR');

    const invertedRange = await request(app)
      .get('/api/v1/export?from=2026-12-31&to=2026-12-01')
      .set('Authorization', `Bearer ${token}`);
    expect(invertedRange.status).toBe(422);
    expect(invertedRange.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('Regression: PUT /api/v1/items/:id validates order_id, resyncs both old & new order itemSummary, and maps P2002 to 409', async () => {
    const token = makeAuthToken();
    const itemId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    const oldOrderId = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1';
    const newOrderId = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc2';
    const now = new Date('2026-12-10T10:00:00Z');

    const existingItem = {
      id: itemId,
      orderId: oldOrderId,
      itemPosition: 1,
      namaBarang: 'KERIPIK',
      kategori: 'Makanan',
      brandInfo: null,
      jumlah: 2,
      satuan: 'pcs',
      estimasiNilai: BigInt(50000),
      declaredValue: '3.00',
      negaraTujuan: 'KR',
      catatanAdmin: null,
      riskLevel: 'low',
      riskScore: '0.080',
      riskReason: 'Aman',
      riskModelVersion: 'mock-rf-v1',
      isDangerous: false,
      status: 'pending',
      source: 'manual',
      originalMessage: null,
      approvedAt: null,
      createdAt: now,
      updatedAt: now,
      order: { session: { phoneNumber: '+6281234561234' } },
    };

    // Moving to non-existent order_id -> 404 NOT_FOUND
    vi.spyOn(prisma.item, 'findUnique').mockResolvedValueOnce(existingItem);
    vi.spyOn(prisma.order, 'findUnique').mockResolvedValueOnce(null);
    const missingOrderRes = await request(app)
      .put(`/api/v1/items/${itemId}`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        order_id: newOrderId,
        nama_barang: 'KERIPIK',
        kategori: 'Makanan',
        jumlah: 2,
        satuan: 'pcs',
        estimasi_nilai: 50000,
      });
    expect(missingOrderRes.status).toBe(404);
    expect(missingOrderRes.body.error.code).toBe('NOT_FOUND');

    // Moving from oldOrderId to newOrderId -> resyncs BOTH orders
    vi.spyOn(prisma.item, 'findUnique').mockResolvedValueOnce(existingItem);
    vi.spyOn(prisma.order, 'findUnique').mockResolvedValueOnce({ id: newOrderId });
    vi.spyOn(prisma.item, 'update').mockResolvedValueOnce({
      ...existingItem,
      orderId: newOrderId,
    });
    vi.spyOn(prisma.item, 'findMany')
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ namaBarang: 'KERIPIK' }]);
    const orderUpdateSpy = vi.spyOn(prisma.order, 'update').mockResolvedValue({});

    const moveRes = await request(app)
      .put(`/api/v1/items/${itemId}`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        order_id: newOrderId,
        nama_barang: 'KERIPIK',
        kategori: 'Makanan',
        jumlah: 2,
        satuan: 'pcs',
        estimasi_nilai: 50000,
      });
    expect(moveRes.status).toBe(200);
    expect(orderUpdateSpy).toHaveBeenCalledWith({
      where: { id: oldOrderId },
      data: { itemSummary: null },
    });
    expect(orderUpdateSpy).toHaveBeenCalledWith({
      where: { id: newOrderId },
      data: { itemSummary: 'KERIPIK' },
    });

    // Unhandled Prisma P2002 maps to 409 CONFLICT
    const p2002Err = new Error('Unique constraint failed');
    p2002Err.code = 'P2002';
    vi.spyOn(prisma.item, 'findUnique').mockRejectedValueOnce(p2002Err);
    const conflictRes = await request(app)
      .get(`/api/v1/items/${itemId}`)
      .set('Authorization', `Bearer ${token}`);
    expect(conflictRes.status).toBe(409);
    expect(conflictRes.body.error.code).toBe('CONFLICT');
  });

  it('Regression: handles concurrent P2002 idempotency race on POST /api/v1/orders and normalizes PATCH /api/v1/orders/:id', async () => {
    const now = new Date('2026-12-10T10:00:00Z');
    const orderId = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
    const existingOrder = {
      id: orderId,
      sessionId: null,
      externalSessionId: 'sess-race',
      idempotencyKey: 'idem-race',
      status: 'open',
      packageRef: 'SDR 5',
      hawb: null,
      grossWeightKg: null,
      currency: 'USD',
      itemSummary: null,
      shipperName: 'OVAN',
      shipperAddress: null,
      shipperPhone: null,
      consigneeName: null,
      consigneeAddress: null,
      consigneePhone: null,
      consigneePostalCode: null,
      consigneeKoreanName: null,
      consigneeKoreanAddress: null,
      pccc: 'P230005391411',
      ecommerceType: 'C',
      forwarderCode: null,
      accountCode: null,
      productUrl: null,
      overseasSellerCode: null,
      overseasSellerName: null,
      purchasingAgentCode: null,
      purchasingAgentName: null,
      marketplaceCode: null,
      marketplaceName: null,
      externalOrderNumber: null,
      notes: null,
      createdAt: now,
      updatedAt: now,
      items: [],
    };

    const p2002Err = new Error('Unique constraint');
    p2002Err.code = 'P2002';

    vi.spyOn(prisma.order, 'findUnique')
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(existingOrder);
    vi.spyOn(prisma, '$transaction').mockRejectedValueOnce(p2002Err);

    const raceRes = await request(app)
      .post('/api/v1/orders')
      .set('X-Internal-Key', 'test-internal-api-key')
      .send({
        idempotency_key: 'idem-race',
        shipper_name: 'OVAN',
        items: [],
      });
    expect(raceRes.status).toBe(200);
    expect(raceRes.body.data.id).toBe(orderId);

    // PATCH rejects immutable idempotency_key
    const immutableRes = await request(app)
      .patch(`/api/v1/orders/${orderId}`)
      .set('X-Internal-Key', 'test-internal-api-key')
      .send({ idempotency_key: 'new-key' });
    expect(immutableRes.status).toBe(422);
    expect(immutableRes.body.error.code).toBe('VALIDATION_ERROR');

    // PATCH normalizes lowercase pccc / ecommerce_type / currency
    vi.spyOn(prisma.order, 'findUnique').mockResolvedValueOnce(existingOrder);
    const updateSpy = vi.spyOn(prisma.order, 'update').mockResolvedValueOnce(existingOrder);
    const normRes = await request(app)
      .patch(`/api/v1/orders/${orderId}`)
      .set('X-Internal-Key', 'test-internal-api-key')
      .send({ pccc: 'p230005391411', ecommerce_type: 'c', currency: 'usd' });
    expect(normRes.status).toBe(200);
    expect(updateSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          currency: 'USD',
          consignee: {
            upsert: {
              create: { pccc: 'P230005391411' },
              update: { pccc: 'P230005391411' },
            },
          },
          customsMetadata: {
            upsert: {
              create: { ecommerceType: 'C' },
              update: { ecommerceType: 'C' },
            },
          },
        }),
      })
    );
  });

  it('supports partial PUT and PATCH /api/v1/items/:id with all fields optional and rejects empty body', async () => {
    const token = makeAuthToken();
    const itemId = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
    const now = new Date('2026-12-10T10:00:00Z');

    const existingItem = {
      id: itemId,
      orderId: null,
      itemPosition: null,
      namaBarang: 'Dodol Garut',
      kategori: 'Makanan',
      brandInfo: null,
      jumlah: 5,
      satuan: 'box',
      estimasiNilai: BigInt(250000),
      declaredValue: null,
      negaraTujuan: 'KR',
      catatanAdmin: null,
      riskLevel: 'low',
      riskScore: '0.080',
      riskReason: 'Aman',
      riskModelVersion: 'mock-rf-v1',
      isDangerous: false,
      status: 'pending',
      source: 'manual',
      originalMessage: null,
      approvedAt: null,
      createdAt: now,
      updatedAt: now,
      order: null,
    };

    // Empty body -> 422 VALIDATION_ERROR
    const emptyRes = await request(app)
      .put(`/api/v1/items/${itemId}`)
      .set('Authorization', `Bearer ${token}`)
      .send({});
    expect(emptyRes.status).toBe(422);
    expect(emptyRes.body.error.code).toBe('VALIDATION_ERROR');

    // Partial PUT updating only jumlah -> 200 OK
    vi.spyOn(prisma.item, 'findUnique').mockResolvedValueOnce(existingItem);
    const putUpdateSpy = vi.spyOn(prisma.item, 'update').mockResolvedValueOnce({
      ...existingItem,
      jumlah: 10,
    });

    const putRes = await request(app)
      .put(`/api/v1/items/${itemId}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ jumlah: 10 });
    expect(putRes.status).toBe(200);
    expect(putRes.body.data.jumlah).toBe(10);
    expect(putRes.body.data.nama_barang).toBe('Dodol Garut');
    expect(putUpdateSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { jumlah: 10 },
      })
    );

    // Partial PATCH updating only catatan_admin -> 200 OK
    vi.spyOn(prisma.item, 'findUnique').mockResolvedValueOnce(existingItem);
    vi.spyOn(prisma.item, 'update').mockResolvedValueOnce({
      ...existingItem,
      catatanAdmin: 'Sudah dicek',
    });

    const patchRes = await request(app)
      .patch(`/api/v1/items/${itemId}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ catatan_admin: 'Sudah dicek' });
    expect(patchRes.status).toBe(200);
    expect(patchRes.body.data.catatan_admin).toBe('Sudah dicek');
  });

  it('maps transient Prisma P1001 connection errors to 503 DATABASE_UNAVAILABLE instead of 500', async () => {
    const token = makeAuthToken();
    const p1001 = Object.assign(new Error("Can't reach database server"), { code: 'P1001' });
    vi.spyOn(prisma.item, 'findMany').mockRejectedValueOnce(p1001);

    const res = await request(app)
      .get('/api/v1/items')
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('DATABASE_UNAVAILABLE');
  });

  it('supports single-field PATCH and PUT /api/v1/orders/:id with empty-string normalization and standalone export with empty date params', async () => {
    const token = makeAuthToken();
    const orderId = 'ffffffff-ffff-4fff-8fff-ffffffffffff';
    const now = new Date('2026-12-10T10:00:00Z');
    const existingOrder = {
      id: orderId,
      sessionId: null,
      externalSessionId: null,
      idempotencyKey: null,
      status: 'open',
      packageRef: 'SDR 1',
      hawb: null,
      grossWeightKg: null,
      currency: 'USD',
      itemSummary: 'KERIPIK',
      shipperName: 'OVAN',
      shipperAddress: null,
      shipperPhone: null,
      consigneeName: null,
      consigneeAddress: null,
      consigneePhone: null,
      consigneePostalCode: null,
      consigneeKoreanName: null,
      consigneeKoreanAddress: null,
      pccc: null,
      ecommerceType: null,
      forwarderCode: null,
      accountCode: null,
      productUrl: null,
      overseasSellerCode: null,
      overseasSellerName: null,
      purchasingAgentCode: null,
      purchasingAgentName: null,
      marketplaceCode: null,
      marketplaceName: null,
      externalOrderNumber: null,
      notes: null,
      createdAt: now,
      updatedAt: now,
      items: [],
    };

    // PATCH with only status + empty currency/ecommerce_type strings -> 200 OK
    vi.spyOn(prisma.order, 'findUnique').mockResolvedValueOnce(existingOrder);
    const patchSpy = vi.spyOn(prisma.order, 'update').mockResolvedValueOnce({
      ...existingOrder,
      status: 'closed',
    });

    const patchRes = await request(app)
      .patch(`/api/v1/orders/${orderId}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ status: 'closed', currency: '', ecommerce_type: '' });
    expect(patchRes.status).toBe(200);
    expect(patchRes.body.data.status).toBe('closed');
    expect(patchSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        data: {
          status: 'closed',
          customsMetadata: {
            upsert: {
              create: { ecommerceType: null },
              update: { ecommerceType: null },
            },
          },
        },
      })
    );

    // PUT with only hawb -> 200 OK
    vi.spyOn(prisma.order, 'findUnique').mockResolvedValueOnce(existingOrder);
    vi.spyOn(prisma.order, 'update').mockResolvedValueOnce({
      ...existingOrder,
      hawb: 'HAWB-777',
    });

    const putRes = await request(app)
      .put(`/api/v1/orders/${orderId}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ hawb: 'HAWB-777' });
    expect(putRes.status).toBe(200);
    expect(putRes.body.data.hawb).toBe('HAWB-777');

    // Empty body or only empty-to-undefined fields -> 422 VALIDATION_ERROR
    const emptyRes = await request(app)
      .patch(`/api/v1/orders/${orderId}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ currency: '' });
    expect(emptyRes.status).toBe(422);

    // GET /api/v1/export rejects approved items without orderId (returns 404 NO_APPROVED_ITEMS)
    vi.spyOn(prisma.item, 'findMany').mockResolvedValueOnce([
      {
        id: 'item-no-order',
        orderId: null,
        itemPosition: null,
        namaBarang: 'Dodol Garut',
        kategori: 'Makanan',
        brandInfo: null,
        jumlah: 2,
        satuan: 'box',
        estimasiNilai: BigInt(100000),
        declaredValue: null,
        approvedAt: now,
        createdAt: now,
        order: null,
      },
    ]);

    const withoutOrderExport = await request(app)
      .get('/api/v1/export?format=csv&from=&to=')
      .set('Authorization', `Bearer ${token}`);
    expect(withoutOrderExport.status).toBe(404);
    expect(withoutOrderExport.body.error.code).toBe('NO_APPROVED_ITEMS');

    // GET /api/v1/export succeeds when approved item has orderId
    vi.spyOn(prisma.item, 'findMany').mockResolvedValueOnce([
      {
        id: 'item-with-order',
        orderId,
        itemPosition: 1,
        namaBarang: 'KERIPIK',
        kategori: 'Makanan',
        brandInfo: null,
        jumlah: 2,
        satuan: 'pcs',
        estimasiNilai: BigInt(100000),
        declaredValue: '6.50',
        approvedAt: now,
        createdAt: now,
        order: existingOrder,
      },
    ]);

    const exportRes = await request(app)
      .get('/api/v1/export?format=csv&from=&to=')
      .set('Authorization', `Bearer ${token}`);
    expect(exportRes.status).toBe(200);
    expect(exportRes.text).toContain('KERIPIK');
  });

  it('supports GET and POST /api/v1/orders/:id/messages for structured WhatsApp verification chats', async () => {
    const orderId = '12121212-1212-4121-8121-121212121212';
    const now = new Date('2026-12-11T00:01:00Z');
    const mockMsgs = [
      {
        id: 'msg-1',
        orderId,
        sessionId: null,
        direction: 'in',
        senderRole: 'customer',
        messageType: 'text',
        text: 'Pengirim: Ovan, Penerima: Gunawan',
        wamid: 'wamid.msg-1',
        intent: 'order',
        metadata: { extracted_fields: ['shipper', 'consignee'] },
        sentAt: now,
        createdAt: now,
      },
    ];

    vi.spyOn(prisma.order, 'findUnique').mockResolvedValueOnce({
      id: orderId,
      chatMessages: mockMsgs,
    });

    const getRes = await request(app)
      .get(`/api/v1/orders/${orderId}/messages`)
      .set('X-Internal-Key', 'test-internal-api-key');
    expect(getRes.status).toBe(200);
    expect(getRes.body.data.order_id).toBe(orderId);
    expect(getRes.body.data.chat_message_count).toBe(1);
    expect(getRes.body.data.raw_whatsapp_message).toBe('Pengirim: Ovan, Penerima: Gunawan');
    expect(getRes.body.data.chat_messages[0].sender_role).toBe('customer');

    const chatCreateMock = vi.fn().mockResolvedValue({});
    vi.spyOn(prisma.order, 'findUnique')
      .mockResolvedValueOnce({ id: orderId, sessionId: null })
      .mockResolvedValueOnce({
        id: orderId,
        chatMessages: [
          ...mockMsgs,
          {
            id: 'msg-2',
            orderId,
            sessionId: null,
            direction: 'in',
            senderRole: 'customer',
            messageType: 'text',
            text: 'Keripik 5 pcs 8.8 USD',
            wamid: null,
            intent: 'order',
            metadata: {},
            sentAt: now,
            createdAt: now,
          },
        ],
      });
    vi.spyOn(prisma, '$transaction').mockImplementationOnce(async (cb) => {
      return cb({ chatMessage: { create: chatCreateMock } });
    });

    const postRes = await request(app)
      .post(`/api/v1/orders/${orderId}/messages`)
      .set('X-Internal-Key', 'test-internal-api-key')
      .send({ raw_whatsapp_message: 'Keripik 5 pcs 8.8 USD' });
    expect(postRes.status).toBe(201);
    expect(chatCreateMock).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          orderId,
          direction: 'in',
          senderRole: 'customer',
          messageType: 'text',
          text: 'Keripik 5 pcs 8.8 USD',
        }),
      })
    );
    expect(postRes.body.data.chat_message_count).toBe(2);
    expect(postRes.body.data.raw_whatsapp_message).toBe(
      'Pengirim: Ovan, Penerima: Gunawan\nKeripik 5 pcs 8.8 USD'
    );
  });

  it('POST /api/v1/items applies defaults for optional kategori, jumlah, satuan, and estimasi_nilai', async () => {
    const token = makeAuthToken();
    const now = new Date();
    const itemCreateSpy = vi.spyOn(prisma.item, 'create').mockResolvedValue({
      id: '22222222-2222-4222-8222-222222222233',
      orderId: null,
      itemPosition: null,
      namaBarang: 'Keripik Pisang',
      kategori: 'Umum',
      brandInfo: null,
      jumlah: 0,
      satuan: 'pcs',
      estimasiNilai: BigInt(0),
      declaredValue: null,
      negaraTujuan: null,
      catatanAdmin: null,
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

    const minRes = await request(app)
      .post('/api/v1/items')
      .set('Authorization', `Bearer ${token}`)
      .send({ nama_barang: 'Keripik Pisang' });

    expect(minRes.status).toBe(201);
    expect(minRes.body.data).toMatchObject({
      nama_barang: 'Keripik Pisang',
      kategori: 'Umum',
      jumlah: 0,
      satuan: 'pcs',
      estimasi_nilai: 0,
    });
    expect(itemCreateSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          namaBarang: 'Keripik Pisang',
          kategori: 'Umum',
          jumlah: 0,
          satuan: 'pcs',
          estimasiNilai: BigInt(0),
        }),
      })
    );

    const blankRes = await request(app)
      .post('/api/v1/items')
      .set('Authorization', `Bearer ${token}`)
      .send({
        nama_barang: 'Keripik Pisang',
        kategori: '',
        jumlah: null,
        satuan: '   ',
        estimasi_nilai: null,
      });

    expect(blankRes.status).toBe(201);
    expect(itemCreateSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          kategori: 'Umum',
          jumlah: 0,
          satuan: 'pcs',
          estimasiNilai: BigInt(0),
        }),
      })
    );
  });

  it('POST /api/v1/orders and POST /api/v1/orders/:id/items accept item with only nama_barang', async () => {
    const orderId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01';
    const now = new Date('2026-12-11T09:00:00Z');
    const createdItem = {
      id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb01',
      orderId,
      itemPosition: 1,
      namaBarang: 'Bumbu Rendang',
      kategori: 'Umum',
      brandInfo: null,
      jumlah: 0,
      satuan: 'pcs',
      estimasiNilai: BigInt(0),
      declaredValue: null,
      negaraTujuan: null,
      catatanAdmin: null,
      riskLevel: 'low',
      riskScore: '0.100',
      riskReason: 'Low risk',
      riskModelVersion: 'mock-rf-v1',
      isDangerous: false,
      status: 'pending',
      source: 'ai_api',
      originalMessage: null,
      approvedAt: null,
      createdAt: now,
      updatedAt: now,
    };

    const orderCreateMock = vi.fn().mockResolvedValue({
      id: orderId,
      sessionId: null,
      externalSessionId: null,
      idempotencyKey: null,
      status: 'open',
      packageRef: null,
      hawb: null,
      grossWeightKg: null,
      currency: 'IDR',
      itemSummary: 'Bumbu Rendang',
      notes: null,
      session: null,
      shipper: null,
      consignee: null,
      customsMetadata: null,
      chatMessages: [],
      items: [createdItem],
      createdAt: now,
      updatedAt: now,
    });

    vi.spyOn(prisma, '$transaction').mockImplementationOnce(async (cb) => {
      return cb({ order: { create: orderCreateMock } });
    });

    const createOrderRes = await request(app)
      .post('/api/v1/orders')
      .set('X-Internal-Key', 'test-internal-api-key')
      .send({
        items: [{ nama_barang: 'Bumbu Rendang' }],
      });

    expect(createOrderRes.status).toBe(201);
    expect(orderCreateMock).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          items: {
            create: [
              expect.objectContaining({
                namaBarang: 'Bumbu Rendang',
                kategori: 'Umum',
                jumlah: 0,
                satuan: 'pcs',
                estimasiNilai: BigInt(0),
              }),
            ],
          },
        }),
      })
    );

    const token = makeAuthToken();
    const txItemCreate = vi.fn().mockResolvedValue(createdItem);
    const txOrderUpdate = vi.fn().mockResolvedValue({});
    vi.spyOn(prisma.order, 'findUnique')
      .mockResolvedValueOnce({ id: orderId, sessionId: null, status: 'open' })
      .mockResolvedValueOnce({
        id: orderId,
        sessionId: null,
        externalSessionId: null,
        idempotencyKey: null,
        status: 'open',
        packageRef: null,
        hawb: null,
        grossWeightKg: null,
        currency: 'IDR',
        itemSummary: 'Bumbu Rendang',
        notes: null,
        session: null,
        shipper: null,
        consignee: null,
        customsMetadata: null,
        chatMessages: [],
        items: [createdItem],
        createdAt: now,
        updatedAt: now,
      });

    vi.spyOn(prisma, '$transaction').mockImplementationOnce(async (cb) => {
      return cb({
        item: {
          aggregate: vi.fn().mockResolvedValue({ _max: { itemPosition: 0 } }),
          create: txItemCreate,
          findMany: vi.fn().mockResolvedValue([{ namaBarang: 'Bumbu Rendang' }]),
        },
        chatMessage: { create: vi.fn() },
        order: { update: txOrderUpdate },
      });
    });

    const addItemRes = await request(app)
      .post(`/api/v1/orders/${orderId}/items`)
      .set('Authorization', `Bearer ${token}`)
      .send({ nama_barang: 'Bumbu Rendang' });

    expect(addItemRes.status).toBe(201);
    expect(txItemCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          orderId,
          namaBarang: 'Bumbu Rendang',
          kategori: 'Umum',
          jumlah: 0,
          satuan: 'pcs',
          estimasiNilai: BigInt(0),
        }),
      })
    );
  });

  it('PATCH /api/v1/items/:id only updates supplied fields and does not overwrite kategori/jumlah/satuan/estimasi_nilai', async () => {
    const token = makeAuthToken();
    const itemId = 'cccccccc-cccc-4ccc-8ccc-cccccccccc01';
    const now = new Date();
    const existingItem = {
      id: itemId,
      orderId: null,
      itemPosition: null,
      namaBarang: 'Kopiko',
      kategori: 'Makanan',
      brandInfo: null,
      jumlah: 7,
      satuan: 'pack',
      estimasiNilai: BigInt(95000),
      declaredValue: null,
      negaraTujuan: null,
      catatanAdmin: null,
      riskLevel: 'low',
      riskScore: '0.080',
      riskReason: 'Low risk',
      riskModelVersion: 'mock-rf-v1',
      isDangerous: false,
      status: 'pending',
      source: 'manual',
      originalMessage: null,
      approvedAt: null,
      createdAt: now,
      updatedAt: now,
      order: null,
    };

    vi.spyOn(prisma.item, 'findUnique').mockResolvedValue(existingItem);
    const updateSpy = vi.spyOn(prisma.item, 'update').mockResolvedValue({
      ...existingItem,
      catatanAdmin: 'Cek fisik OK',
    });

    const patchRes = await request(app)
      .patch(`/api/v1/items/${itemId}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ catatan_admin: 'Cek fisik OK' });

    expect(patchRes.status).toBe(200);
    expect(patchRes.body.data.catatan_admin).toBe('Cek fisik OK');
    const updateArg = updateSpy.mock.calls[0][0].data;
    expect(updateArg).toEqual({ catatanAdmin: 'Cek fisik OK' });
    expect(updateArg).not.toHaveProperty('kategori');
    expect(updateArg).not.toHaveProperty('jumlah');
    expect(updateArg).not.toHaveProperty('satuan');
    expect(updateArg).not.toHaveProperty('estimasiNilai');
  });

  it('POST /api/v1/items/:id/approve rejects jumlah < 1 with 409 INVALID_QUANTITY_FOR_APPROVAL and succeeds when jumlah >= 1', async () => {
    const token = makeAuthToken();
    const itemId = 'dddddddd-dddd-4ddd-8ddd-dddddddddd01';
    const now = new Date();
    const zeroQtyItem = {
      id: itemId,
      orderId: null,
      itemPosition: null,
      namaBarang: 'Kue Lapis',
      kategori: 'Umum',
      brandInfo: null,
      jumlah: 0,
      satuan: 'pcs',
      estimasiNilai: BigInt(0),
      declaredValue: null,
      negaraTujuan: null,
      catatanAdmin: null,
      riskLevel: 'low',
      riskScore: '0.080',
      riskReason: 'Low risk',
      riskModelVersion: 'mock-rf-v1',
      isDangerous: false,
      status: 'pending',
      source: 'manual',
      originalMessage: null,
      approvedAt: null,
      createdAt: now,
      updatedAt: now,
    };

    vi.spyOn(prisma.item, 'findUnique').mockResolvedValueOnce(zeroQtyItem);
    const updateManySpy = vi.spyOn(prisma.item, 'updateMany').mockResolvedValue({ count: 1 });

    const blockedRes = await request(app)
      .post(`/api/v1/items/${itemId}/approve`)
      .set('Authorization', `Bearer ${token}`)
      .send({});

    expect(blockedRes.status).toBe(409);
    expect(blockedRes.body.error.code).toBe('INVALID_QUANTITY_FOR_APPROVAL');
    expect(updateManySpy).not.toHaveBeenCalled();

    const validQtyItem = { ...zeroQtyItem, jumlah: 2 };
    vi.spyOn(prisma.item, 'findUnique')
      .mockResolvedValueOnce(validQtyItem)
      .mockResolvedValueOnce({ ...validQtyItem, status: 'approved', approvedAt: now });

    const okRes = await request(app)
      .post(`/api/v1/items/${itemId}/approve`)
      .set('Authorization', `Bearer ${token}`)
      .send({});

    expect(okRes.status).toBe(200);
    expect(okRes.body.data.status).toBe('approved');
    expect(updateManySpy).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: itemId, status: 'pending', jumlah: { gte: 1 } },
      })
    );
  });

  it('POST /api/v1/auth/forgot-password sends WhatsApp OTP for active admin and prevents user enumeration', async () => {
    vi.spyOn(prisma.adminUser, 'findUnique').mockResolvedValueOnce({
      id: '11111111-1111-4111-8111-111111111111',
      username: 'admin',
      phoneNumber: '+6281234567890',
      isActive: true,
    });
    vi.spyOn(prisma.passwordResetToken, 'findFirst').mockResolvedValueOnce(null);
    vi.spyOn(prisma, '$transaction').mockImplementationOnce(async (cb) => {
      const tx = {
        passwordResetToken: {
          updateMany: vi.fn().mockResolvedValue({ count: 0 }),
          create: vi.fn().mockResolvedValue({ id: 'tok-reset-1' }),
        },
      };
      return cb(tx);
    });
    const waSpy = vi.spyOn(whatsappService, 'sendWhatsAppReply').mockResolvedValue({ ok: true });

    const validRes = await request(app)
      .post('/api/v1/auth/forgot-password')
      .set('X-Forwarded-For', '10.10.1.1')
      .send({ username: 'admin' });

    expect(validRes.status).toBe(200);
    expect(validRes.body.data.message).toContain('Jika akun terdaftar');
    expect(waSpy).toHaveBeenCalledTimes(1);
    expect(waSpy.mock.calls[0][0]).toBe('+6281234567890');
    expect(waSpy.mock.calls[0][1]).toMatch(/\d{6}/);

    // Unknown user returns identical 200 without sending WhatsApp
    vi.spyOn(prisma.adminUser, 'findUnique').mockResolvedValueOnce(null);
    const unknownRes = await request(app)
      .post('/api/v1/auth/forgot-password')
      .set('X-Forwarded-For', '10.10.1.2')
      .send({ username: 'nonexistent' });

    expect(unknownRes.status).toBe(200);
    expect(unknownRes.body.data.message).toBe(validRes.body.data.message);
    expect(waSpy).toHaveBeenCalledTimes(1);
  });

  it('POST /api/v1/auth/reset-password resets password with valid OTP, revokes old JWT, and rejects invalid/replayed OTP', async () => {
    const oldHash = await bcrypt.hash('OldPassword1', 4);
    const adminId = '11111111-1111-4111-8111-111111111111';
    const otp = '482910';
    const otpHash = authService.hashResetOtp('admin', otp);
    const changedAt = new Date('2026-12-18T08:00:00.000Z');

    vi.spyOn(prisma.adminUser, 'findUnique').mockResolvedValueOnce({
      id: adminId,
      username: 'admin',
      passwordHash: oldHash,
      isActive: true,
      tokenVersion: 0,
    });
    vi.spyOn(prisma.passwordResetToken, 'findFirst').mockResolvedValueOnce({
      id: 'tok-valid-1',
      adminUserId: adminId,
      tokenHash: otpHash,
      attempts: 0,
      maxAttempts: 5,
      expiresAt: new Date(Date.now() + 600_000),
      usedAt: null,
    });
    vi.spyOn(prisma, '$transaction').mockImplementationOnce(async (cb) => {
      const tx = {
        passwordResetToken: {
          updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        },
        adminUser: {
          update: vi.fn().mockResolvedValue({
            id: adminId,
            username: 'admin',
            tokenVersion: 1,
            passwordChangedAt: changedAt,
          }),
        },
      };
      return cb(tx);
    });

    const resetRes = await request(app)
      .post('/api/v1/auth/reset-password')
      .set('X-Forwarded-For', '10.10.2.1')
      .send({
        username: 'admin',
        otp,
        new_password: 'NewPassword2',
        confirm_password: 'NewPassword2',
      });

    expect(resetRes.status).toBe(200);
    expect(resetRes.body.data.password_changed_at).toBe(changedAt.toISOString());
    expect(JSON.stringify(resetRes.body)).not.toContain('NewPassword2');
    expect(JSON.stringify(resetRes.body)).not.toContain(otp);

    // Old JWT (tv=0) rejected when DB now has tokenVersion=1
    vi.spyOn(prisma.adminUser, 'findUnique').mockResolvedValueOnce({
      id: adminId,
      username: 'admin',
      isActive: true,
      tokenVersion: 1,
    });
    const staleToken = makeAuthToken({ tv: 0 });
    const revokedRes = await request(app)
      .get('/api/v1/items')
      .set('Authorization', `Bearer ${staleToken}`);
    expect(revokedRes.status).toBe(401);
    expect(revokedRes.body.error.code).toBe('TOKEN_REVOKED');

    // New JWT (tv=1) accepted
    vi.spyOn(prisma.adminUser, 'findUnique').mockResolvedValueOnce({
      id: adminId,
      username: 'admin',
      isActive: true,
      tokenVersion: 1,
    });
    vi.spyOn(prisma.item, 'findMany').mockResolvedValueOnce([]);
    vi.spyOn(prisma.item, 'count').mockResolvedValue(0);
    const freshToken = makeAuthToken({ tv: 1 });
    const okRes = await request(app)
      .get('/api/v1/items')
      .set('Authorization', `Bearer ${freshToken}`);
    expect(okRes.status).toBe(200);

    // Expired/replayed OTP returns 400 INVALID_RESET_TOKEN
    vi.spyOn(prisma.adminUser, 'findUnique').mockResolvedValueOnce({
      id: adminId,
      username: 'admin',
      passwordHash: oldHash,
      isActive: true,
      tokenVersion: 1,
    });
    vi.spyOn(prisma.passwordResetToken, 'findFirst').mockResolvedValueOnce(null);
    const replayRes = await request(app)
      .post('/api/v1/auth/reset-password')
      .set('X-Forwarded-For', '10.10.2.2')
      .send({
        username: 'admin',
        otp,
        new_password: 'NewPassword3',
        confirm_password: 'NewPassword3',
      });
    expect(replayRes.status).toBe(400);
    expect(replayRes.body.error.code).toBe('INVALID_RESET_TOKEN');
  });

  it('POST /api/v1/auth/recovery-reset-password validates X-Recovery-Key and resets password with JWT revocation', async () => {
    const oldHash = await bcrypt.hash('OldPassword1', 4);
    const adminId = '11111111-1111-4111-8111-111111111111';
    const changedAt = new Date('2026-12-18T08:05:00.000Z');

    // Missing env config -> 503
    const unconfiguredRes = await request(app)
      .post('/api/v1/auth/recovery-reset-password')
      .set('X-Forwarded-For', '10.10.3.1')
      .send({
        username: 'admin',
        new_password: 'NewPassword2',
        confirm_password: 'NewPassword2',
      });
    expect(unconfiguredRes.status).toBe(503);
    expect(unconfiguredRes.body.error.code).toBe('RECOVERY_NOT_CONFIGURED');

    process.env.ADMIN_RECOVERY_KEY = 'emergency-recovery-secret-key';

    // Missing header -> 401
    const missingHdrRes = await request(app)
      .post('/api/v1/auth/recovery-reset-password')
      .set('X-Forwarded-For', '10.10.3.2')
      .send({
        username: 'admin',
        new_password: 'NewPassword2',
        confirm_password: 'NewPassword2',
      });
    expect(missingHdrRes.status).toBe(401);

    // Wrong header -> 403
    const wrongHdrRes = await request(app)
      .post('/api/v1/auth/recovery-reset-password')
      .set('X-Forwarded-For', '10.10.3.3')
      .set('X-Recovery-Key', 'wrong-secret')
      .send({
        username: 'admin',
        new_password: 'NewPassword2',
        confirm_password: 'NewPassword2',
      });
    expect(wrongHdrRes.status).toBe(403);
    expect(wrongHdrRes.body.error.code).toBe('FORBIDDEN');

    // Valid key + unknown user -> 404
    vi.spyOn(prisma.adminUser, 'findUnique').mockResolvedValueOnce(null);
    const notFoundRes = await request(app)
      .post('/api/v1/auth/recovery-reset-password')
      .set('X-Forwarded-For', '10.10.3.4')
      .set('X-Recovery-Key', 'emergency-recovery-secret-key')
      .send({
        username: 'ghost',
        new_password: 'NewPassword2',
        confirm_password: 'NewPassword2',
      });
    expect(notFoundRes.status).toBe(404);
    expect(notFoundRes.body.error.code).toBe('NOT_FOUND');

    // Valid key + valid user -> 200
    vi.spyOn(prisma.adminUser, 'findUnique').mockResolvedValueOnce({
      id: adminId,
      username: 'admin',
      passwordHash: oldHash,
      isActive: true,
      tokenVersion: 1,
    });
    vi.spyOn(prisma, '$transaction').mockImplementationOnce(async (cb) => {
      const tx = {
        passwordResetToken: {
          updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        },
        adminUser: {
          update: vi.fn().mockResolvedValue({
            id: adminId,
            username: 'admin',
            tokenVersion: 2,
            passwordChangedAt: changedAt,
          }),
        },
      };
      return cb(tx);
    });

    const okRes = await request(app)
      .post('/api/v1/auth/recovery-reset-password')
      .set('X-Forwarded-For', '10.10.3.5')
      .set('X-Recovery-Key', 'emergency-recovery-secret-key')
      .send({
        username: 'admin',
        new_password: 'NewPassword2',
        confirm_password: 'NewPassword2',
      });
    expect(okRes.status).toBe(200);
    expect(okRes.body.data.user).toEqual({ id: adminId, username: 'admin' });
    expect(okRes.body.data.password_changed_at).toBe(changedAt.toISOString());
  });

  it('enforces rate limits on forgot-password (3/15m) and reset-password (5/15m)', async () => {
    vi.spyOn(prisma.adminUser, 'findUnique').mockResolvedValue(null);

    for (let i = 0; i < 3; i += 1) {
      const res = await request(app)
        .post('/api/v1/auth/forgot-password')
        .set('X-Forwarded-For', '10.99.0.1')
        .send({ username: 'unknown' });
      expect(res.status).toBe(200);
    }
    const forgotLimited = await request(app)
      .post('/api/v1/auth/forgot-password')
      .set('X-Forwarded-For', '10.99.0.1')
      .send({ username: 'unknown' });
    expect(forgotLimited.status).toBe(429);
    expect(forgotLimited.body.error.code).toBe('RATE_LIMITED');
    expect(forgotLimited.body.error.request_id).toBeDefined();

    for (let i = 0; i < 5; i += 1) {
      const res = await request(app)
        .post('/api/v1/auth/reset-password')
        .set('X-Forwarded-For', '10.99.0.2')
        .send({
          username: 'unknown',
          otp: '123456',
          new_password: 'ValidPassword1',
          confirm_password: 'ValidPassword1',
        });
      expect(res.status).toBe(400);
    }
    const resetLimited = await request(app)
      .post('/api/v1/auth/reset-password')
      .set('X-Forwarded-For', '10.99.0.2')
      .send({
        username: 'unknown',
        otp: '123456',
        new_password: 'ValidPassword1',
        confirm_password: 'ValidPassword1',
      });
    expect(resetLimited.status).toBe(429);
    expect(resetLimited.body.error.code).toBe('RATE_LIMITED');
  });

  it('GET and PATCH /api/v1/auth/profile return and partially update admin profile with validation & conflict handling', async () => {
    const adminId = '11111111-1111-4111-8111-111111111111';
    const token = makeAuthToken();
    const now = new Date('2026-12-18T12:00:00.000Z');

    // Unauthorized without token
    const unauthRes = await request(app).get('/api/v1/auth/profile');
    expect(unauthRes.status).toBe(401);

    // GET /api/v1/auth/profile (1st findUnique = requireAuth, 2nd = getAdminProfile)
    vi.spyOn(prisma.adminUser, 'findUnique')
      .mockResolvedValueOnce({ id: adminId, username: 'admin', isActive: true, tokenVersion: 0 })
      .mockResolvedValueOnce({
        id: adminId,
        username: 'admin',
        phoneNumber: '+6281234567890',
        isActive: true,
        lastLoginAt: now,
        passwordChangedAt: null,
        createdAt: now,
        updatedAt: now,
      });

    const getRes = await request(app)
      .get('/api/v1/auth/profile')
      .set('Authorization', `Bearer ${token}`);
    expect(getRes.status).toBe(200);
    expect(getRes.body.data).toEqual({
      id: adminId,
      username: 'admin',
      phone_number: '+6281234567890',
      last_login_at: now.toISOString(),
      password_changed_at: null,
      created_at: now.toISOString(),
      updated_at: now.toISOString(),
    });

    // PATCH empty body -> 422
    const emptyRes = await request(app)
      .patch('/api/v1/auth/profile')
      .set('Authorization', `Bearer ${token}`)
      .send({});
    expect(emptyRes.status).toBe(422);
    expect(emptyRes.body.error.code).toBe('VALIDATION_ERROR');

    // PATCH forbidden field -> 422
    const forbiddenFieldRes = await request(app)
      .patch('/api/v1/auth/profile')
      .set('Authorization', `Bearer ${token}`)
      .send({ token_version: 99 });
    expect(forbiddenFieldRes.status).toBe(422);

    // PATCH valid partial update
    const updateSpy = vi.spyOn(prisma.adminUser, 'update').mockResolvedValueOnce({
      id: adminId,
      username: 'admin_ops',
      phoneNumber: '+6281999888777',
      lastLoginAt: now,
      passwordChangedAt: null,
      createdAt: now,
      updatedAt: now,
    });

    const patchRes = await request(app)
      .patch('/api/v1/auth/profile')
      .set('Authorization', `Bearer ${token}`)
      .send({ username: 'admin_ops', phone_number: '6281999888777' });

    expect(patchRes.status).toBe(200);
    expect(patchRes.body.data.username).toBe('admin_ops');
    expect(patchRes.body.data.phone_number).toBe('+6281999888777');
    expect(updateSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: adminId },
        data: { username: 'admin_ops', phoneNumber: '+6281999888777' },
      })
    );

    // PATCH duplicate username -> 409 CONFLICT
    updateSpy.mockRejectedValueOnce(Object.assign(new Error('Unique'), { code: 'P2002' }));
    const conflictRes = await request(app)
      .patch('/api/v1/auth/profile')
      .set('Authorization', `Bearer ${token}`)
      .send({ username: 'existing_user' });
    expect(conflictRes.status).toBe(409);
    expect(conflictRes.body.error.code).toBe('CONFLICT');
  });

  it('POST /api/v1/auth/change-password validates current password, revokes old JWT, issues fresh JWT, and enforces rate limit', async () => {
    const adminId = '11111111-1111-4111-8111-111111111111';
    const oldHash = await bcrypt.hash('OldPassword1', 4);
    const changedAt = new Date('2026-12-18T12:30:00.000Z');
    const oldToken = makeAuthToken({ tv: 0 });

    // Wrong current_password -> 401 INVALID_CREDENTIALS
    vi.spyOn(prisma.adminUser, 'findUnique')
      .mockResolvedValueOnce({ id: adminId, username: 'admin', isActive: true, tokenVersion: 0 })
      .mockResolvedValueOnce({ id: adminId, username: 'admin', passwordHash: oldHash, isActive: true });

    const wrongRes = await request(app)
      .post('/api/v1/auth/change-password')
      .set('Authorization', `Bearer ${oldToken}`)
      .set('X-Forwarded-For', '10.20.1.1')
      .send({
        current_password: 'WrongPassword1',
        new_password: 'NewPassword2',
        confirm_password: 'NewPassword2',
      });
    expect(wrongRes.status).toBe(401);
    expect(wrongRes.body.error.code).toBe('INVALID_CREDENTIALS');

    // Happy path -> 200 with new access_token & revoked old token
    vi.spyOn(prisma.adminUser, 'findUnique')
      .mockResolvedValueOnce({ id: adminId, username: 'admin', isActive: true, tokenVersion: 0 })
      .mockResolvedValueOnce({ id: adminId, username: 'admin', passwordHash: oldHash, isActive: true });
    vi.spyOn(prisma, '$transaction').mockImplementationOnce(async (cb) =>
      cb({
        passwordResetToken: { updateMany: vi.fn().mockResolvedValue({ count: 0 }) },
        adminUser: {
          update: vi.fn().mockResolvedValue({
            id: adminId,
            username: 'admin',
            tokenVersion: 1,
            passwordChangedAt: changedAt,
          }),
        },
      })
    );

    const okRes = await request(app)
      .post('/api/v1/auth/change-password')
      .set('Authorization', `Bearer ${oldToken}`)
      .set('X-Forwarded-For', '10.20.1.2')
      .send({
        current_password: 'OldPassword1',
        new_password: 'NewPassword2',
        confirm_password: 'NewPassword2',
      });

    expect(okRes.status).toBe(200);
    expect(okRes.body.data.access_token).toBeTypeOf('string');
    expect(okRes.body.data.token_type).toBe('Bearer');
    expect(okRes.body.data.password_changed_at).toBe(changedAt.toISOString());
    expect(JSON.stringify(okRes.body)).not.toContain('OldPassword1');
    expect(JSON.stringify(okRes.body)).not.toContain('NewPassword2');

    // Old token (tv=0) is rejected with 401 TOKEN_REVOKED
    vi.spyOn(prisma.adminUser, 'findUnique').mockResolvedValueOnce({
      id: adminId,
      username: 'admin',
      isActive: true,
      tokenVersion: 1,
    });
    const staleRes = await request(app)
      .get('/api/v1/auth/profile')
      .set('Authorization', `Bearer ${oldToken}`);
    expect(staleRes.status).toBe(401);
    expect(staleRes.body.error.code).toBe('TOKEN_REVOKED');

    // Fresh token returned by change-password succeeds
    vi.spyOn(prisma.adminUser, 'findUnique')
      .mockResolvedValueOnce({ id: adminId, username: 'admin', isActive: true, tokenVersion: 1 })
      .mockResolvedValueOnce({
        id: adminId,
        username: 'admin',
        phoneNumber: null,
        isActive: true,
        lastLoginAt: changedAt,
        passwordChangedAt: changedAt,
        createdAt: changedAt,
        updatedAt: changedAt,
      });
    const freshRes = await request(app)
      .get('/api/v1/auth/profile')
      .set('Authorization', `Bearer ${okRes.body.data.access_token}`);
    expect(freshRes.status).toBe(200);

    // Rate limit 5/15m on change-password
    for (let i = 0; i < 5; i += 1) {
      const r = await request(app)
        .post('/api/v1/auth/change-password')
        .set('Authorization', `Bearer ${oldToken}`)
        .set('X-Forwarded-For', '10.20.99.1')
        .send({ current_password: '' });
      expect(r.status).toBe(422);
    }
    const limitedRes = await request(app)
      .post('/api/v1/auth/change-password')
      .set('Authorization', `Bearer ${oldToken}`)
      .set('X-Forwarded-For', '10.20.99.1')
      .send({ current_password: '' });
    expect(limitedRes.status).toBe(429);
    expect(limitedRes.body.error.code).toBe('RATE_LIMITED');
  });
});
