import { describe, it, expect } from 'vitest';

const { env } = require('../../src/config/env');
const {
  extractMessagesFromWahaWebhook,
  isWithin24HourWindow,
  normalizeAdminWaDigits,
  formatAdminEscalationSuffix,
} = require('../../src/services/whatsapp.service');

describe('WAHA Webhook Extractor & Anti-Ban Guards', () => {
  it('extracts valid 1-on-1 text message and strips @c.us suffix', () => {
    const msgs = extractMessagesFromWahaWebhook({
      event: 'message',
      session: 'default',
      payload: {
        id: 'true_6281234561234@c.us_3EB0123',
        from: '6281234561234@c.us',
        fromMe: false,
        body: 'Halo min mau kirim barang ke Korea',
      },
    });
    expect(msgs).toHaveLength(1);
    expect(msgs[0]).toEqual({
      id: 'true_6281234561234@c.us_3EB0123',
      from: '6281234561234',
      replyChatId: '6281234561234@c.us',
      type: 'text',
      text: { body: 'Halo min mau kirim barang ke Korea' },
    });
  });

  it('preserves @lid JID in replyChatId while keeping stripped from for E.164 storage', () => {
    const msgs = extractMessagesFromWahaWebhook({
      event: 'message',
      session: 'WA_TESTING',
      payload: {
        id: 'false_41833182847211@lid_3EB0456',
        from: '41833182847211@lid',
        fromMe: false,
        body: 'Halo kak',
      },
    });
    expect(msgs).toHaveLength(1);
    expect(msgs[0]).toEqual({
      id: 'false_41833182847211@lid_3EB0456',
      from: '41833182847211',
      replyChatId: '41833182847211@lid',
      type: 'text',
      text: { body: 'Halo kak' },
    });
  });

  it('ignores self-sent (fromMe: true), group, broadcast, newsletter, and non-message events', () => {
    expect(
      extractMessagesFromWahaWebhook({
        event: 'message',
        payload: { id: '1', from: '6281234561234@c.us', fromMe: true, body: 'echo' },
      })
    ).toEqual([]);

    expect(
      extractMessagesFromWahaWebhook({
        event: 'message',
        payload: { id: '2', from: '120363000000@g.us', fromMe: false, body: 'group chat' },
      })
    ).toEqual([]);

    expect(
      extractMessagesFromWahaWebhook({
        event: 'message',
        payload: { id: '3', from: 'status@broadcast', fromMe: false, body: 'status' },
      })
    ).toEqual([]);

    expect(
      extractMessagesFromWahaWebhook({
        event: 'message',
        payload: { id: '4', from: '120363000000@newsletter', fromMe: false, body: 'channel' },
      })
    ).toEqual([]);

    expect(
      extractMessagesFromWahaWebhook({
        event: 'session.status',
        payload: { status: 'WORKING' },
      })
    ).toEqual([]);
  });

  it('enforces Meta 24-hour customer service window', () => {
    const now = new Date();
    const within1h = new Date(now.getTime() - 60 * 60 * 1000);
    const over25h = new Date(now.getTime() - 25 * 60 * 60 * 1000);
    expect(isWithin24HourWindow(within1h)).toBe(true);
    expect(isWithin24HourWindow(over25h)).toBe(false);
  });

  it('formats ADMIN_WHATSAPP_NUMBER into wa.me link for escalation', () => {
    const prev = env.adminWhatsappNumber;
    try {
      expect(normalizeAdminWaDigits('+62 812-3456-7890')).toBe('6281234567890');
      expect(normalizeAdminWaDigits('081234567890')).toBe('6281234567890');

      env.adminWhatsappNumber = '0812-3456-7890';
      expect(formatAdminEscalationSuffix()).toContain('https://wa.me/6281234567890');

      env.adminWhatsappNumber = '';
      expect(formatAdminEscalationSuffix()).toContain('Tim admin kami akan segera menghubungi Anda.');
    } finally {
      env.adminWhatsappNumber = prev;
    }
  });
});
