const axios = require('axios');
const { prisma } = require('../config/prisma');
const { env } = require('../config/env');
const { toE164, toWhatsAppId, maskPhone } = require('../utils/phone');
const { withRetry } = require('../utils/retry');
const { callChat, predictRisk } = require('./ai.service');
const { syncOrderItemSummary } = require('./orders.service');
const { SATUAN_VALUES } = require('../validators/items.validator');

const _WA_24H_WINDOW_MS = 24 * 60 * 60 * 1000;
const _chatSendQueues = new Map();
const _inFlightChats = new Map();

function markChatInFlight(chatKey) {
  const tracker = _inFlightChats.get(chatKey) || { count: 0, stacked: false };
  tracker.count += 1;
  if (tracker.count > 1) {
    tracker.stacked = true;
  }
  _inFlightChats.set(chatKey, tracker);
  return tracker;
}

function releaseChatInFlight(chatKey) {
  const tracker = _inFlightChats.get(chatKey);
  if (!tracker) return;
  tracker.count -= 1;
  if (tracker.count <= 0) {
    _inFlightChats.delete(chatKey);
  }
}

function isChatStacked(chatKey) {
  return Boolean(_inFlightChats.get(chatKey)?.stacked);
}

function sleep(ms) {
  if (!ms || ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function computeHumanTypingDelayMs(text) {
  if (env.nodeEnv === 'test') return 0;
  const minMs = Math.max(500, env.wahaMinTypingMs || 1500);
  const maxMs = Math.max(minMs, env.wahaMaxTypingMs || 3800);
  const lenFactor = Math.min(1200, Math.round(String(text || '').length * 12));
  const jitter = Math.floor(Math.random() * (maxMs - minMs + 1));
  return Math.min(maxMs + 1200, minMs + jitter + Math.round(lenFactor * 0.4));
}

function isWithin24HourWindow(lastActiveAt) {
  if (!lastActiveAt) return true;
  const ts = lastActiveAt instanceof Date ? lastActiveAt.getTime() : Date.parse(String(lastActiveAt));
  if (Number.isNaN(ts)) return true;
  return Date.now() - ts <= _WA_24H_WINDOW_MS;
}

function enqueuePerChat(chatId, taskFn) {
  const prev = _chatSendQueues.get(chatId) || Promise.resolve();
  const next = prev
    .catch(() => {})
    .then(taskFn)
    .finally(() => {
      if (_chatSendQueues.get(chatId) === next) {
        _chatSendQueues.delete(chatId);
      }
    });
  _chatSendQueues.set(chatId, next);
  return next;
}

async function wahaBestEffort(path, body, headers) {
  try {
    await axios.post(`${env.wahaBaseUrl}${path}`, body, { timeout: 5000, headers });
  } catch {
    // Best-effort typing/seen indicators must never block message delivery
  }
}

async function sendWahaHumanLikeReply(toPhone, text, options = {}) {
  const chatId = options.replyChatId || `${toWhatsAppId(toPhone)}@c.us`;
  const headers = { 'Content-Type': 'application/json' };
  if (env.wahaApiKey) {
    headers['X-Api-Key'] = env.wahaApiKey;
  }

  return enqueuePerChat(chatId, async () => {
    await wahaBestEffort('/api/sendSeen', { session: env.wahaSession, chatId }, headers);
    await wahaBestEffort('/api/startTyping', { session: env.wahaSession, chatId }, headers);
    await sleep(computeHumanTypingDelayMs(text));
    await wahaBestEffort('/api/stopTyping', { session: env.wahaSession, chatId }, headers);

    return withRetry(
      async () => {
        const sendPayload = { session: env.wahaSession, chatId, text };
        const quoteKey = options.chatKey || chatId;
        const quoteId =
          options.replyToMessageId ||
          (options.quoteIfStacked && isChatStacked(quoteKey) ? options.messageId : undefined);
        if (quoteId) {
          sendPayload.reply_to = quoteId;
        }
        const response = await axios.post(
          `${env.wahaBaseUrl}/api/sendText`,
          sendPayload,
          { timeout: 10000, headers }
        );
        return response.data;
      },
      {
        delaysMs: [1000, 2000],
        shouldRetry: (err) => {
          if (!axios.isAxiosError(err)) return false;
          if (!err.response) return true;
          return err.response.status >= 500 || err.response.status === 429;
        },
      }
    );
  });
}

/**
 * Sends a text reply via WAHA (with anti-ban typing & pacing) or Meta WhatsApp Cloud API (10s timeout, 2x retry).
 */
async function sendWhatsAppReply(toPhone, text, requestId, options = {}) {
  if (options.lastActiveAt && !isWithin24HourWindow(options.lastActiveAt)) {
    console.warn(`[${requestId || 'wa'}] Outside 24h customer window; skipping free-form reply to ${maskPhone(toPhone)}`);
    return { skipped: true, reason: 'OUTSIDE_24H_WINDOW' };
  }

  if (env.wahaBaseUrl) {
    return sendWahaHumanLikeReply(toPhone, text, options);
  }

  if (!env.whatsappToken || !env.whatsappPhoneNumberId) {
    console.info(`[${requestId || 'wa'}] WhatsApp credentials not set; skipping send to ${maskPhone(toPhone)}`);
    return { skipped: true };
  }

  const url = `https://graph.facebook.com/${env.whatsappGraphVersion}/${env.whatsappPhoneNumberId}/messages`;
  const payload = {
    messaging_product: 'whatsapp',
    to: toWhatsAppId(toPhone),
    type: 'text',
    text: { body: text },
  };
  const quoteKey = options.chatKey || toWhatsAppId(toPhone);
  const quoteId =
    options.replyToMessageId ||
    (options.quoteIfStacked && isChatStacked(quoteKey) ? options.messageId : undefined);
  if (quoteId) {
    payload.context = { message_id: quoteId };
  }

  return withRetry(
    async () => {
      const response = await axios.post(url, payload, {
        timeout: 10000,
        headers: {
          Authorization: `Bearer ${env.whatsappToken}`,
          'Content-Type': 'application/json',
        },
      });
      return response.data;
    },
    {
      delaysMs: [1000, 2000],
      shouldRetry: (err) => {
        if (!axios.isAxiosError(err)) return false;
        if (!err.response) return true;
        return err.response.status >= 500 || err.response.status === 429;
      },
    }
  );
}

/**
 * Extracts incoming message objects from Meta webhook payload.
 */
function extractMessagesFromWebhook(body) {
  const results = [];
  if (!body || !Array.isArray(body.entry)) return results;

  for (const entry of body.entry) {
    const changes = Array.isArray(entry.changes) ? entry.changes : [];
    for (const change of changes) {
      const messages = change?.value?.messages;
      if (!Array.isArray(messages)) continue;
      for (const msg of messages) {
        if (msg && msg.id && msg.from) {
          results.push(msg);
        }
      }
    }
  }
  return results;
}

function resolveMessageType(rawType) {
  if (rawType === 'text' || rawType === 'image' || rawType === 'document') {
    return rawType;
  }
  return 'other';
}

/**
 * Persists incoming WhatsApp message idempotently BEFORE returning 200 to Meta.
 * Returns { session, chatMessage, isDuplicate }.
 */
async function persistIncomingMessage(msg) {
  const phoneE164 = toE164(msg.from);
  const textBody =
    msg.type === 'text' ? (msg.text?.body || '').slice(0, 2000) : `[non-text:${msg.type || 'unknown'}]`;
  const messageType = resolveMessageType(msg.type);

  const session = await prisma.session.upsert({
    where: { phoneNumber: phoneE164 },
    update: { lastActiveAt: new Date() },
    create: {
      phoneNumber: phoneE164,
      partialItems: [],
      lastActiveAt: new Date(),
    },
  });

  try {
    const chatMessage = await prisma.chatMessage.create({
      data: {
        sessionId: session.id,
        direction: 'in',
        senderRole: 'customer',
        messageType,
        text: textBody,
        wamid: msg.id,
        sentAt: new Date(),
      },
    });
    return { session, chatMessage, isDuplicate: false };
  } catch (err) {
    // Prisma unique constraint violation on wamid -> duplicate webhook delivery
    if (err && err.code === 'P2002') {
      return { session, chatMessage: null, isDuplicate: true };
    }
    throw err;
  }
}

function normalizeCompareText(val) {
  return String(val || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function normalizePhoneDigits(val) {
  return String(val || '').replace(/[^\d]/g, '');
}

function shouldCreateNewOrder(existingOrder, firstItem = {}, messageText = '') {
  if (!existingOrder) return true;

  const hasExistingData =
    (Array.isArray(existingOrder.items) && existingOrder.items.length > 0) ||
    Boolean(existingOrder.shipper) ||
    Boolean(existingOrder.consignee);
  if (!hasExistingData) return false;

  if (/\b(order|pesanan|pengiriman|kirim|paket)\s+(baru|lagi|berbeda|lain)\b|\bbuat\s+baru\b/i.test(messageText)) {
    return true;
  }

  const oldConsignee = existingOrder.consignee;
  if (oldConsignee) {
    if (
      firstItem.nama_penerima &&
      oldConsignee.name &&
      normalizeCompareText(firstItem.nama_penerima) !== normalizeCompareText(oldConsignee.name)
    ) {
      return true;
    }
    if (
      firstItem.alamat_tujuan &&
      oldConsignee.address &&
      normalizeCompareText(firstItem.alamat_tujuan) !== normalizeCompareText(oldConsignee.address)
    ) {
      return true;
    }
    if (
      firstItem.no_telp_penerima &&
      oldConsignee.phone &&
      normalizePhoneDigits(firstItem.no_telp_penerima) !== normalizePhoneDigits(oldConsignee.phone)
    ) {
      return true;
    }
  }

  const oldShipper = existingOrder.shipper;
  if (oldShipper) {
    if (
      firstItem.nama_pengirim &&
      oldShipper.name &&
      normalizeCompareText(firstItem.nama_pengirim) !== normalizeCompareText(oldShipper.name)
    ) {
      return true;
    }
    if (
      firstItem.alamat_pengirim &&
      oldShipper.address &&
      normalizeCompareText(firstItem.alamat_pengirim) !== normalizeCompareText(oldShipper.address)
    ) {
      return true;
    }
  }

  const existingCountries = new Set(
    (existingOrder.items || []).map((it) => normalizeCompareText(it.negaraTujuan)).filter(Boolean)
  );
  if (
    firstItem.negara_tujuan &&
    existingCountries.size > 0 &&
    !existingCountries.has(normalizeCompareText(firstItem.negara_tujuan))
  ) {
    return true;
  }

  return false;
}

function filterDuplicateItemsForExistingOrder(existingItems = [], extractedItems = [], messageText = '') {
  if (!existingItems.length || !extractedItems.length) return extractedItems;

  const existingKeys = new Set(
    existingItems.map(
      (it) => `${normalizeCompareText(it.namaBarang)}|${Number(it.jumlah) || 1}|${normalizeCompareText(it.satuan)}`
    )
  );
  const normMsg = normalizeCompareText(messageText);

  return extractedItems.filter((raw) => {
    const nama = normalizeCompareText(raw.nama_barang);
    const jumlah = Math.max(1, parseInt(raw.jumlah, 10) || 1);
    const satuan = normalizeCompareText(raw.satuan || 'pcs');
    const key = `${nama}|${jumlah}|${satuan}`;

    if (!existingKeys.has(key)) return true;
    if (extractedItems.length > 1) return false;
    return nama.length > 0 && normMsg.includes(nama);
  });
}

async function getOrCreateOpenOrder(sessionId, firstItem = {}, messageText = '') {
  const existing = await prisma.order.findFirst({
    where: { sessionId, status: 'open' },
    orderBy: { createdAt: 'desc' },
    include: {
      shipper: true,
      consignee: true,
      items: {
        where: { status: { not: 'deleted' } },
        select: { id: true, namaBarang: true, jumlah: true, satuan: true, negaraTujuan: true },
      },
    },
  });
  if (existing && !shouldCreateNewOrder(existing, firstItem, messageText)) {
    return existing;
  }

  const created = await prisma.order.create({
    data: {
      sessionId,
      status: 'open',
    },
  });
  return { ...created, items: [] };
}

function normalizeAdminWaDigits(rawNumber) {
  const digits = String(rawNumber || '').replace(/[^\d]/g, '');
  if (!digits) return '';
  if (digits.startsWith('0')) {
    return `62${digits.slice(1)}`;
  }
  return digits;
}

async function sendWahaAdminContact(toPhone, options = {}) {
  const digits = normalizeAdminWaDigits(env.adminWhatsappNumber);
  if (!env.wahaBaseUrl || !digits) return { skipped: true };

  const chatId = options.replyChatId || `${toWhatsAppId(toPhone)}@c.us`;
  const headers = { 'Content-Type': 'application/json' };
  if (env.wahaApiKey) {
    headers['X-Api-Key'] = env.wahaApiKey;
  }

  return enqueuePerChat(chatId, async () => {
    await wahaBestEffort(
      '/api/sendContactVcard',
      {
        session: env.wahaSession,
        chatId,
        contacts: [
          {
            fullName: 'Admin GO Saudagar',
            organization: 'GO Saudagar',
            phoneNumber: `+${digits}`,
            whatsappId: digits,
          },
        ],
      },
      headers
    );
  });
}

function formatAdminEscalationSuffix() {
  const digits = normalizeAdminWaDigits(env.adminWhatsappNumber);
  if (!digits) {
    return '\n\nTim admin kami akan segera menghubungi Anda.';
  }
  return `\n\nUntuk pengecekan & bantuan lebih lanjut, langsung chat admin kami ya Kak: https://wa.me/${digits}`;
}

function formatConfirmationSummary(savedItems) {
  const lines = savedItems.map((item, idx) => {
    const nilai = Number(item.estimasiNilai);
    const nilaiSuffix = nilai > 0 ? `, ± Rp${nilai.toLocaleString('id-ID')}` : '';
    return `${idx + 1}. ${item.namaBarang} (${item.jumlah} ${item.satuan}${nilaiSuffix})`;
  });
  return (
    'Ringkasan pesanan yang sudah masuk:\n' +
    lines.join('\n') +
    '\n\nTim admin kami cek dulu ya Kak, nanti langsung dikabari kalau sudah oke atau ada yang perlu dikonfirmasi.'
  );
}

/**
 * Orchestrates AI /chat -> /predict-risk -> DB persistence -> WhatsApp reply.
 */
async function processIncomingMessage({ session, chatMessage, msg, requestId }) {
  const phoneE164 = session.phoneNumber;
  const chatKey = msg.replyChatId || phoneE164;
  markChatInFlight(chatKey);

  try {
    if (msg.type !== 'text') {
      const reply =
        'Maaf, saat ini layanan kami hanya mendukung pesan teks. Silakan kirim detail barang kiriman Anda dalam bentuk teks ya.';
      await prisma.chatMessage.create({
        data: {
          sessionId: session.id,
          direction: 'out',
          senderRole: 'bot',
          messageType: 'text',
          text: reply,
          intent: 'other',
          sentAt: new Date(),
        },
      });
      await sendWhatsAppReply(phoneE164, reply, requestId, {
        replyChatId: msg.replyChatId,
        chatKey,
        messageId: msg.id,
        quoteIfStacked: true,
      });
      return;
    }

  const recentMessages = await prisma.chatMessage.findMany({
    where: {
      sessionId: session.id,
      id: { not: chatMessage.id },
    },
    orderBy: { createdAt: 'desc' },
    take: 10,
  });

  const history = recentMessages
    .reverse()
    .map((m) => ({
      role: m.direction === 'in' ? 'user' : 'assistant',
      content: m.text,
    }));

  const pendingItems = Array.isArray(session.partialItems) ? session.partialItems : [];

  let chatRes;
  try {
    chatRes = await callChat(
      {
        session_id: session.id,
        message: chatMessage.text,
        history,
        pending_items: pendingItems,
      },
      requestId
    );
  } catch (err) {
    console.error(`[${requestId || 'wa'}] /chat failed for session ${session.id}:`, err.message);

    await prisma.aiInferenceLog.create({
      data: {
        sessionId: session.id,
        requestId: requestId || null,
        intent: 'other',
        status: 'error',
        errorCode: err.code || 'AI_SERVICE_UNAVAILABLE',
      },
    });

    const adminInfo = env.adminWhatsappNumber ? ` atau hubungi admin di ${env.adminWhatsappNumber}` : '';
    const fallbackReply = `Maaf, layanan sedang sibuk. Silakan coba lagi sebentar lagi${adminInfo}.`;

    await prisma.chatMessage.create({
      data: {
        sessionId: session.id,
        direction: 'out',
        senderRole: 'bot',
        messageType: 'text',
        text: fallbackReply,
        intent: 'other',
        sentAt: new Date(),
      },
    });
    await sendWhatsAppReply(phoneE164, fallbackReply, requestId, {
      replyChatId: msg.replyChatId,
      chatKey,
      messageId: msg.id,
      quoteIfStacked: true,
    });
    return;
  }

  // Record intent on incoming message & full audit trail (Checklist B21)
  await Promise.all([
    prisma.chatMessage.update({
      where: { id: chatMessage.id },
      data: { intent: chatRes.intent || 'other' },
    }),
    prisma.aiInferenceLog.create({
      data: {
        sessionId: session.id,
        requestId: requestId || null,
        intent: chatRes.intent || 'other',
        extractedItems: chatRes.extracted_items || [],
        missingFields: chatRes.missing_fields || [],
        escalate: Boolean(chatRes.escalate),
        escalationReason: chatRes.escalation_reason || null,
        model: chatRes.model || null,
        latencyMs: typeof chatRes.latency_ms === 'number' ? chatRes.latency_ms : null,
        status: 'success',
      },
    }),
  ]);

  let finalReply = chatRes.reply || 'Terima kasih, pesan Anda sudah kami terima.';
  const missingFields = Array.isArray(chatRes.missing_fields) ? chatRes.missing_fields : [];
  const extractedItems = Array.isArray(chatRes.extracted_items) ? chatRes.extracted_items : [];
  let hasHighRiskItem = false;
  let linkedOrderId = null;

  if (missingFields.length > 0) {
    // Incomplete order: store partial_items in session, do NOT save to items table
    await prisma.session.update({
      where: { id: session.id },
      data: {
        partialItems: Array.isArray(chatRes.partial_items) ? chatRes.partial_items : [],
      },
    });
  } else if (extractedItems.length > 0) {
    // Complete items: clear partial_items, ensure open order, predict risk & save
    await prisma.session.update({
      where: { id: session.id },
      data: { partialItems: [] },
    });

    const firstItem = extractedItems[0] || {};
    const order = await getOrCreateOpenOrder(session.id, firstItem, chatMessage.text);
    linkedOrderId = order.id;
    const itemsToSave = filterDuplicateItemsForExistingOrder(order.items || [], extractedItems, chatMessage.text);
    const savedItems = [];

    for (const rawItem of itemsToSave) {
      const normalizedCountry =
        typeof rawItem.negara_tujuan === 'string'
          ? rawItem.negara_tujuan.trim().toUpperCase()
          : '';
      const negaraTujuan = /^[A-Z]{2}$/.test(normalizedCountry) ? normalizedCountry : null;
      const normalizedUnit = String(rawItem.satuan || '').trim().toLowerCase();
      const satuan = SATUAN_VALUES.includes(normalizedUnit) ? normalizedUnit : 'pcs';

      const risk = await predictRisk(
        {
          nama_barang: rawItem.nama_barang,
          kategori: rawItem.kategori,
          negara_tujuan: negaraTujuan,
        },
        requestId
      );

      const isHigh = risk?.risk_level === 'high' || Boolean(risk?.is_dangerous);
      if (isHigh) hasHighRiskItem = true;

      const created = await prisma.item.create({
        data: {
          orderId: order.id,
          namaBarang: String(rawItem.nama_barang).slice(0, 120),
          kategori: String(rawItem.kategori || 'Umum').slice(0, 60),
          brandInfo: rawItem.brand_info ? String(rawItem.brand_info).slice(0, 120) : null,
          jumlah: Math.max(1, parseInt(rawItem.jumlah, 10) || 1),
          satuan,
          estimasiNilai: BigInt(Math.max(0, Math.round(Number(rawItem.estimasi_nilai) || 0))),
          negaraTujuan,
          riskLevel: risk ? risk.risk_level : null,
          riskScore: risk ? risk.risk_score : null,
          riskReason: risk ? (risk.reason ?? null) : null,
          riskModelVersion: risk ? (risk.model_version ?? null) : null,
          isDangerous: risk ? Boolean(risk.is_dangerous ?? isHigh) : false,
          status: 'pending',
          source: 'whatsapp',
          originalMessage: chatMessage.text,
        },
      });
      savedItems.push(created);
    }

    const weightSum = itemsToSave.reduce((acc, it) => {
      const w = Number(it.berat_kg);
      return Number.isFinite(w) && w > 0 ? acc + w : acc;
    }, 0);

    const erdUpdates = [
      syncOrderItemSummary(order.id),
      prisma.chatMessage.update({
        where: { id: chatMessage.id },
        data: { orderId: order.id },
      }),
    ];

    if (weightSum > 0) {
      erdUpdates.push(
        prisma.order.update({
          where: { id: order.id },
          data: { grossWeightKg: Number(weightSum.toFixed(2)) },
        })
      );
    }

    if (firstItem.nama_pengirim || firstItem.alamat_pengirim || firstItem.no_telp_pengirim) {
      erdUpdates.push(
        prisma.orderShipper.upsert({
          where: { orderId: order.id },
          update: {
            name: firstItem.nama_pengirim ? String(firstItem.nama_pengirim).slice(0, 120) : undefined,
            address: firstItem.alamat_pengirim ? String(firstItem.alamat_pengirim) : undefined,
            phone: firstItem.no_telp_pengirim ? String(firstItem.no_telp_pengirim).slice(0, 30) : undefined,
          },
          create: {
            orderId: order.id,
            name: firstItem.nama_pengirim ? String(firstItem.nama_pengirim).slice(0, 120) : null,
            address: firstItem.alamat_pengirim ? String(firstItem.alamat_pengirim) : null,
            phone: firstItem.no_telp_pengirim ? String(firstItem.no_telp_pengirim).slice(0, 30) : null,
          },
        })
      );
    }

    if (
      firstItem.nama_penerima ||
      firstItem.alamat_tujuan ||
      firstItem.no_telp_penerima ||
      firstItem.kode_pos_penerima ||
      firstItem.pccc
    ) {
      erdUpdates.push(
        prisma.orderConsignee.upsert({
          where: { orderId: order.id },
          update: {
            name: firstItem.nama_penerima ? String(firstItem.nama_penerima).slice(0, 120) : undefined,
            address: firstItem.alamat_tujuan ? String(firstItem.alamat_tujuan) : undefined,
            phone: firstItem.no_telp_penerima ? String(firstItem.no_telp_penerima).slice(0, 30) : undefined,
            postalCode: firstItem.kode_pos_penerima ? String(firstItem.kode_pos_penerima).slice(0, 20) : undefined,
            pccc: firstItem.pccc ? String(firstItem.pccc).slice(0, 20) : undefined,
          },
          create: {
            orderId: order.id,
            name: firstItem.nama_penerima ? String(firstItem.nama_penerima).slice(0, 120) : null,
            address: firstItem.alamat_tujuan ? String(firstItem.alamat_tujuan) : null,
            phone: firstItem.no_telp_penerima ? String(firstItem.no_telp_penerima).slice(0, 30) : null,
            postalCode: firstItem.kode_pos_penerima ? String(firstItem.kode_pos_penerima).slice(0, 20) : null,
            pccc: firstItem.pccc ? String(firstItem.pccc).slice(0, 20) : null,
          },
        })
      );
    }

    await Promise.all(erdUpdates);
    if (savedItems.length > 0) {
      finalReply = `${finalReply}\n\n${formatConfirmationSummary(savedItems)}`;
    }
  }

  if (chatRes.escalate || hasHighRiskItem) {
    if (hasHighRiskItem) {
      finalReply +=
        '\n\nPerhatian: Salah satu barang terdeteksi berisiko tinggi dan memerlukan pemeriksaan regulasi oleh admin terlebih dahulu.';
    }
    finalReply += formatAdminEscalationSuffix();
  }

  await prisma.chatMessage.create({
    data: {
      sessionId: session.id,
      orderId: linkedOrderId,
      direction: 'out',
      senderRole: 'bot',
      messageType: 'text',
      text: finalReply,
      intent: chatRes.intent || 'other',
      sentAt: new Date(),
    },
  });

  await sendWhatsAppReply(phoneE164, finalReply, requestId, {
    lastActiveAt: session.lastActiveAt,
    replyChatId: msg.replyChatId,
    chatKey,
    messageId: msg.id,
    quoteIfStacked: true,
  });

  if (chatRes.escalate || hasHighRiskItem) {
    await sendWahaAdminContact(phoneE164, { replyChatId: msg.replyChatId });
  }
  } finally {
    releaseChatInFlight(chatKey);
  }
}

/**
 * Extracts incoming 1-on-1 message objects from a WAHA webhook payload.
 * Ignores non-message events, self-sent messages (fromMe), groups, broadcasts, and newsletters.
 */
function extractMessagesFromWahaWebhook(body) {
  if (!body || body.event !== 'message' || !body.payload) return [];
  const p = body.payload;
  if (p.fromMe === true || !p.id || !p.from) return [];

  const fromStr = String(p.from);
  if (fromStr.endsWith('@g.us') || fromStr === 'status@broadcast' || fromStr.endsWith('@newsletter')) {
    return [];
  }

  const cleanPhone = fromStr.replace(/@(c\.us|s\.whatsapp\.net|lid)$/i, '');
  const replyChatId = fromStr.endsWith('@lid') ? fromStr : `${cleanPhone}@c.us`;
  const textBody = typeof p.body === 'string' ? p.body : '';
  return [
    {
      id: String(p.id),
      from: cleanPhone,
      replyChatId,
      type: textBody ? 'text' : p.hasMedia ? 'media' : 'unknown',
      text: { body: textBody },
    },
  ];
}

module.exports = {
  sendWhatsAppReply,
  sendWahaAdminContact,
  shouldCreateNewOrder,
  filterDuplicateItemsForExistingOrder,
  markChatInFlight,
  releaseChatInFlight,
  isChatStacked,
  normalizeAdminWaDigits,
  formatAdminEscalationSuffix,
  extractMessagesFromWebhook,
  extractMessagesFromWahaWebhook,
  isWithin24HourWindow,
  persistIncomingMessage,
  processIncomingMessage,
};
