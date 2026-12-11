import { describe, it, expect } from 'vitest';

const {
  extractMessagesFromWahaWebhook,
  isWithin24HourWindow,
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
      type: 'text',
      text: { body: 'Halo min mau kirim barang ke Korea' },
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
});
