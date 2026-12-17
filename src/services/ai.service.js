const axios = require('axios');
const { env } = require('../config/env');
const { withRetry } = require('../utils/retry');
const { UpstreamError } = require('../utils/errors');

const RETRYABLE_STATUSES = new Set([429, 502, 503, 504]);

function isRetryableAxiosError(err) {
  if (!err || !axios.isAxiosError(err)) return false;
  if (!err.response) return true; // network error / timeout
  return RETRYABLE_STATUSES.has(err.response.status);
}

function buildHeaders(requestId) {
  const headers = {
    'Content-Type': 'application/json',
  };
  if (env.internalApiKey) {
    headers['X-Internal-Key'] = env.internalApiKey;
  }
  if (requestId) {
    headers['X-Request-Id'] = requestId;
  }
  return headers;
}

/**
 * Deterministic mock for /chat when AI_MOCK_MODE=true.
 */
function mockChatResponse({ message, pending_items: pendingItems = [] }) {
  const lower = String(message || '').toLowerCase();

  if (/(resep|rendang|cuaca|politik|bola|coding)/.test(lower)) {
    return {
      reply:
        'Maaf, saya hanya bisa membantu seputar layanan jastip dan pengiriman kargo internasional GO Saudagar. Ada yang bisa kami bantu soal itu?',
      intent: 'out_of_context',
      extracted_items: [],
      missing_fields: [],
      escalate: false,
      escalation_reason: null,
      model: 'mock-ai-v1',
      latency_ms: 15,
    };
  }

  if (/\b(komplain|keluhan|rusak|hilang|cs|admin|marah)\b/.test(lower)) {
    return {
      reply: 'Mohon maaf atas ketidaknyamanannya. Tim admin kami akan segera membantu Anda.',
      intent: 'escalation',
      extracted_items: [],
      missing_fields: [],
      escalate: true,
      escalation_reason: 'complaint',
      model: 'mock-ai-v1',
      latency_ms: 15,
    };
  }

  if (/^(halo|hai|hi|selamat|assalamualaikum|permisi)\b/.test(lower) && lower.length < 30) {
    return {
      reply: 'Halo! Ada yang bisa kami bantu soal jastip atau pengiriman kargo?',
      intent: 'greeting',
      extracted_items: [],
      missing_fields: [],
      escalate: false,
      escalation_reason: null,
      model: 'mock-ai-v1',
      latency_ms: 10,
    };
  }

  if (/(ongkir|tarif|biaya|cara kirim|syarat|faq|jadwal|korea|malaysia)\??$/.test(lower) && !/\d/.test(lower)) {
    return {
      reply:
        'Untuk pengiriman kargo internasional (Korea & Malaysia), silakan sebutkan nama barang, kategori, jumlah, dan estimasi nilainya dalam Rupiah agar kami bantu catat.',
      intent: 'faq',
      extracted_items: [],
      missing_fields: [],
      escalate: false,
      escalation_reason: null,
      model: 'mock-ai-v1',
      latency_ms: 15,
    };
  }

  // Parse simple order pattern, e.g. "kimchi 3 pcs 450rb" or "baterai lithium 2 pcs 300000"
  const qtyMatch = lower.match(/(\d+)\s*(pcs|pack|btl|kg|box|pasang|set)/i);
  const priceMatch = lower.match(/(\d+)\s*(rb|ribu|jt|juta)?\b(?:\s*$|\s+ke\s+)/i) || lower.match(/(?:rp\.?\s*)(\d+)/i);

  let estimasiNilai = null;
  if (lower.includes('rb') || lower.includes('ribu')) {
    const m = lower.match(/(\d+)\s*(?:rb|ribu)/i);
    if (m) estimasiNilai = parseInt(m[1], 10) * 1000;
  } else if (lower.includes('jt') || lower.includes('juta')) {
    const m = lower.match(/(\d+)\s*(?:jt|juta)/i);
    if (m) estimasiNilai = parseInt(m[1], 10) * 1000000;
  } else if (priceMatch) {
    const val = parseInt(priceMatch[1], 10);
    if (val >= 1000) estimasiNilai = val;
  }

  const jumlah = qtyMatch ? parseInt(qtyMatch[1], 10) : null;
  const satuan = qtyMatch ? qtyMatch[2].toLowerCase() : 'pcs';

  const baseName =
    pendingItems.length > 0 && pendingItems[0].nama_barang
      ? pendingItems[0].nama_barang
      : message.split(/\d/)[0].replace(/mau kirim|tolong catat|kirim/gi, '').trim() || 'Barang Kiriman';

  const kategori = /baterai|power\s*bank|hp|laptop|elektronik/i.test(lower)
    ? 'Elektronik'
    : /kimchi|makanan|snack|kue/i.test(lower)
      ? 'Makanan'
      : 'Umum';

  const missingFields = [];
  if (!jumlah) missingFields.push('jumlah');
  if (estimasiNilai === null) missingFields.push('estimasi_nilai');

  if (missingFields.length > 0) {
    return {
      reply: `Baik, kami bantu catat ${baseName}-nya ya. Mohon informasikan ${missingFields.join(' dan ')} dalam angka?`,
      intent: 'order',
      extracted_items: [],
      missing_fields: missingFields,
      partial_items: [{ nama_barang: baseName.slice(0, 120), kategori }],
      escalate: false,
      escalation_reason: null,
      model: 'mock-ai-v1',
      latency_ms: 20,
    };
  }

  return {
    reply: `Siap! ${baseName} ${jumlah} ${satuan} senilai ± Rp${estimasiNilai.toLocaleString('id-ID')} sudah kami catat.`,
    intent: 'order',
    extracted_items: [
      {
        nama_barang: baseName.slice(0, 120),
        kategori,
        jumlah,
        satuan,
        estimasi_nilai: estimasiNilai,
      },
    ],
    missing_fields: [],
    escalate: false,
    escalation_reason: null,
    model: 'mock-ai-v1',
    latency_ms: 20,
  };
}

/**
 * Deterministic mock for /predict-risk when AI_MOCK_MODE=true.
 */
function mockPredictRisk({ nama_barang, kategori }) {
  const text = `${nama_barang} ${kategori}`.toLowerCase();
  if (/(lithium|baterai|power\s*bank|aerosol|senjata|narkoba|obat terlarang|cair|mudah terbakar)/.test(text)) {
    return {
      risk_level: 'high',
      risk_score: 0.92,
      is_dangerous: true,
      reason: 'Barang berisiko tinggi: memerlukan pemeriksaan regulasi pengiriman udara/kepabeanan.',
      model_version: 'mock-rf-v1',
    };
  }
  if (/(kosmetik|skincare|suplemen|vitamin|elektronik|parfum)/.test(text)) {
    return {
      risk_level: 'medium',
      risk_score: 0.52,
      is_dangerous: false,
      reason: 'Memerlukan verifikasi izin edar atau dokumen tambahan.',
      model_version: 'mock-rf-v1',
    };
  }
  return {
    risk_level: 'low',
    risk_score: 0.08,
    is_dangerous: false,
    reason: 'Kategori barang umum dengan risiko rendah.',
    model_version: 'mock-rf-v1',
  };
}

/**
 * Calls FastAPI POST /chat with 25s timeout and 2x retry (1s, 3s backoff).
 */
async function callChat(payload, requestId) {
  if (env.aiMockMode) {
    return mockChatResponse(payload);
  }

  try {
    return await withRetry(
      async () => {
        const response = await axios.post(`${env.aiServiceUrl}/chat`, payload, {
          timeout: 25000,
          headers: buildHeaders(requestId),
        });
        return response.data;
      },
      {
        delaysMs: [1000, 3000],
        shouldRetry: isRetryableAxiosError,
      }
    );
  } catch (err) {
    if (axios.isAxiosError(err)) {
      if (err.code === 'ECONNABORTED' || err.response?.status === 504) {
        throw new UpstreamError('Layanan AI melewati batas waktu.', 'LLM_TIMEOUT', 504);
      }
      if (err.response?.status === 429) {
        throw new UpstreamError('Kuota layanan AI sedang penuh.', 'RATE_LIMITED', 429);
      }
      if (err.response?.status === 502) {
        throw new UpstreamError('Penyedia LLM mengalami gangguan.', 'LLM_UPSTREAM_ERROR', 502);
      }
    }
    throw new UpstreamError('Layanan AI tidak dapat dihubungi.', 'AI_SERVICE_UNAVAILABLE', 503);
  }
}

/**
 * Calls FastAPI POST /predict-risk with 5s timeout and 2x retry.
 * Returns null on failure so caller can degrade gracefully (API_CONTRACT 7).
 */
async function predictRisk({ nama_barang, kategori, negara_tujuan = null }, requestId) {
  if (env.aiMockMode) {
    return mockPredictRisk({ nama_barang, kategori, negara_tujuan });
  }

  try {
    return await withRetry(
      async () => {
        const body = { nama_barang, kategori };
        if (negara_tujuan) {
          body.negara_tujuan = negara_tujuan;
        }
        const response = await axios.post(`${env.aiServiceUrl}/predict-risk`, body, {
          timeout: 5000,
          headers: buildHeaders(requestId),
        });
        return response.data;
      },
      {
        delaysMs: [500, 1000],
        shouldRetry: isRetryableAxiosError,
      }
    );
  } catch (err) {
    console.warn(`[${requestId || 'ai'}] /predict-risk failed, degrading gracefully:`, err.message);
    return null;
  }
}

/**
 * Checks FastAPI GET /health with short timeout.
 */
async function checkAiHealth() {
  if (env.aiMockMode) {
    return 'ok';
  }
  try {
    const response = await axios.get(`${env.aiServiceUrl}/health`, {
      timeout: 3000,
      headers: buildHeaders(),
    });
    if (response.status === 200 && response.data?.status === 'ok') {
      return 'ok';
    }
    return 'degraded';
  } catch (err) {
    return 'down';
  }
}

module.exports = {
  callChat,
  predictRisk,
  checkAiHealth,
  mockChatResponse,
  mockPredictRisk,
};
