jest.mock('../../config/database', () => ({
  query: jest.fn(),
  transaction: jest.fn(),
  pool: { query: jest.fn() },
}));

jest.mock('../../config/env', () => ({
  env: {
    WHATSAPP_ACCESS_TOKEN: 'test-token',
    WHATSAPP_PHONE_NUMBER_ID: '123456789',
    WHATSAPP_API_VERSION: 'v21.0',
    WHATSAPP_TEMPLATE_DEBT: 'debter_debt_notification',
    WHATSAPP_TEMPLATE_PAYMENT: '',
    WHATSAPP_TEMPLATE_INVITE: '',
    WHATSAPP_TEMPLATE_REMINDER: '',
    WHATSAPP_TEMPLATE_LANGUAGE: 'uz',
  },
}));

jest.mock('../../utils/logger', () => ({
  logger: { info: jest.fn(), error: jest.fn(), warn: jest.fn() },
}));

import {
  normalizePhone,
  isWhatsAppConfigured,
  buildTemplatePayload,
  sendWhatsAppTemplate,
} from '../../utils/whatsapp';

describe('whatsapp.normalizePhone', () => {
  it('normalizes local 8XXXXXXXXX numbers to 998 format', () => {
    expect(normalizePhone('8 90 123 45 67')).toBe('998901234567');
  });

  it('normalizes +998 numbers', () => {
    expect(normalizePhone('+998 90 123-45-67')).toBe('998901234567');
  });

  it('keeps already normalized numbers', () => {
    expect(normalizePhone('998901234567')).toBe('998901234567');
  });
});

describe('whatsapp.isWhatsAppConfigured', () => {
  it('returns true when token and phone number id are set', () => {
    expect(isWhatsAppConfigured()).toBe(true);
  });
});

describe('whatsapp.buildTemplatePayload', () => {
  it('builds a template message payload with body parameters', () => {
    const payload = buildTemplatePayload('998901234567', 'debter_debt_notification', ['Do\'kon', '100 000 UZS', 'izoh']);

    expect(payload.messaging_product).toBe('whatsapp');
    expect(payload.to).toBe('998901234567');
    expect((payload.template as any).name).toBe('debter_debt_notification');
    expect((payload.template as any).language).toEqual({ code: 'uz' });
    expect((payload.template as any).components).toEqual([
      {
        type: 'body',
        parameters: [
          { type: 'text', text: 'Do\'kon' },
          { type: 'text', text: '100 000 UZS' },
          { type: 'text', text: 'izoh' },
        ],
      },
    ]);
  });

  it('omits components when there are no body params', () => {
    const payload = buildTemplatePayload('998901234567', 'simple_template');
    expect((payload.template as any).components).toBeUndefined();
  });
});

describe('whatsapp.sendWhatsAppTemplate', () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  it('returns success with message id on 200', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ messages: [{ id: 'wamid.ABC123' }] }),
    }) as unknown as typeof fetch;

    const result = await sendWhatsAppTemplate('+998901234567', 'debter_debt_notification', ['a', 'b']);

    expect(result).toEqual({ success: true, messageId: 'wamid.ABC123' });
    expect(global.fetch).toHaveBeenCalledWith(
      expect.stringContaining('/v21.0/123456789/messages'),
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({ Authorization: 'Bearer test-token' }),
      })
    );
  });

  it('returns error with Graph API error message on failure', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      json: async () => ({ error: { message: 'Template not found', code: 132001 } }),
    }) as unknown as typeof fetch;

    const result = await sendWhatsAppTemplate('+998901234567', 'bad_template');

    expect(result.success).toBe(false);
    expect(result.error).toBe('Template not found');
  });
});
