const axios = require('axios');
const { prisma } = require('../config/prisma');
const { env } = require('../config/env');
const { toE164, toWhatsAppId, maskPhone } = require('../utils/phone');
const { withRetry } = require('../utils/retry');
const { callChat, predictRisk } = require('./ai.service');
const { syncOrderItemSummary } = require('./orders.service');
const { SATUAN_VALUES } = require('../validators/items.validator');

/**
 * Sends a text reply via Meta WhatsApp Cloud API (10s timeout, 2x retry).
 */
async function sendWhatsAppReply(toPhone, text, requestId) {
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

async function getOrCreateOpenOrder(sessionId) {
  const existing = await prisma.order.findFirst({
    where: { sessionId, status: 'open' },
  });
  if (existing) return existing;

  return prisma.order.create({
    data: {
      sessionId,
      status: 'open',
    },
  });
}

function formatAdminEscalationSuffix() {
  if (!env.adminWhatsappNumber) {
    return '\n\nTim admin kami akan segera menghubungi Anda.';
  }
  return `\n\nUntuk bantuan lebih lanjut, silakan hubungi admin kami di WhatsApp: ${env.adminWhatsappNumber}`;
}

function formatConfirmationSummary(savedItems) {
  const lines = savedItems.map(
    (item, idx) =>
      `${idx + 1}. ${item.namaBarang} · ${item.jumlah} ${item.satuan} · ± Rp${Number(item.estimasiNilai).toLocaleString('id-ID')}`
  );
  return (
    'Data barang Anda sudah kami catat dan menunggu validasi admin:\n' +
    lines.join('\n') +
    '\nKami akan menghubungi Anda jika ada yang perlu diperjelas.'
  );
}

/**
 * Orchestrates AI /chat -> /predict-risk -> DB persistence -> WhatsApp reply.
 */
async function processIncomingMessage({ session, chatMessage, msg, requestId }) {
  const phoneE164 = session.phoneNumber;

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
    await sendWhatsAppReply(phoneE164, reply, requestId);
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
    await sendWhatsAppReply(phoneE164, fallbackReply, requestId);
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

    const order = await getOrCreateOpenOrder(session.id);
    linkedOrderId = order.id;
    const savedItems = [];

    for (const rawItem of extractedItems) {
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

      const isHigh = risk?.risk_level === 'high';
      if (isHigh) hasHighRiskItem = true;

      const created = await prisma.item.create({
        data: {
          orderId: order.id,
          namaBarang: String(rawItem.nama_barang).slice(0, 120),
          kategori: String(rawItem.kategori).slice(0, 60),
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

    await Promise.all([
      syncOrderItemSummary(order.id),
      prisma.chatMessage.update({
        where: { id: chatMessage.id },
        data: { orderId: order.id },
      }),
    ]);
    finalReply = `${finalReply}\n\n${formatConfirmationSummary(savedItems)}`;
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

  await sendWhatsAppReply(phoneE164, finalReply, requestId);
}

module.exports = {
  sendWhatsAppReply,
  extractMessagesFromWebhook,
  persistIncomingMessage,
  processIncomingMessage,
};
