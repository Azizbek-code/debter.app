import { env } from '../config/env';
import { logger } from './logger';

const GRAPH_BASE_URL = 'https://graph.facebook.com';

/**
 * Normalize phone to international format without + (e.g. 998901234567)
 */
export function normalizePhone(raw: string): string {
  let phone = raw.replace(/[\s\-\+\(\)]/g, '');
  if (phone.startsWith('8')) {
    phone = '998' + phone.slice(1);
  } else if (!phone.startsWith('998')) {
    phone = '998' + phone;
  }
  return phone;
}

export function isWhatsAppConfigured(): boolean {
  return !!(env.WHATSAPP_ACCESS_TOKEN && env.WHATSAPP_PHONE_NUMBER_ID);
}

interface TemplateBodyParams {
  type: 'text';
  text: string;
}

interface TemplateComponent {
  type: 'body';
  parameters: TemplateBodyParams[];
}

export function buildTemplatePayload(
  phone: string,
  templateName: string,
  bodyParams: string[] = [],
  language: string = env.WHATSAPP_TEMPLATE_LANGUAGE
): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    messaging_product: 'whatsapp',
    recipient_type: 'individual',
    to: phone,
    type: 'template',
    template: {
      name: templateName,
      language: { code: language },
    },
  };

  if (bodyParams.length > 0) {
    const components: TemplateComponent[] = [
      { type: 'body', parameters: bodyParams.map((text) => ({ type: 'text', text })) },
    ];
    (payload.template as Record<string, unknown>).components = components;
  }

  return payload;
}

export interface WhatsAppSendResult {
  success: boolean;
  messageId?: string;
  error?: string;
}

/**
 * Send a template message via WhatsApp Cloud API (Meta)
 */
export async function sendWhatsAppTemplate(
  phone: string,
  templateName: string,
  bodyParams: string[] = [],
  language?: string
): Promise<WhatsAppSendResult> {
  if (!isWhatsAppConfigured()) {
    logger.warn('WhatsApp Cloud API credentials not configured, skipping WhatsApp send');
    return { success: false, error: 'WHATSAPP_ACCESS_TOKEN or WHATSAPP_PHONE_NUMBER_ID not configured' };
  }

  if (!templateName) {
    logger.warn('WhatsApp template name is empty, skipping WhatsApp send');
    return { success: false, error: 'Template name is empty' };
  }

  const to = normalizePhone(phone);
  const url = `${GRAPH_BASE_URL}/${env.WHATSAPP_API_VERSION}/${env.WHATSAPP_PHONE_NUMBER_ID}/messages`;
  const payload = buildTemplatePayload(to, templateName, bodyParams, language);

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${env.WHATSAPP_ACCESS_TOKEN}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });

    const data = await response.json() as {
      messages?: Array<{ id: string }>;
      error?: { message?: string; code?: number };
    };

    if (response.ok && data.messages && data.messages.length > 0) {
      logger.info(`WhatsApp message sent to ${to}, message_id: ${data.messages[0].id}`);
      return { success: true, messageId: data.messages[0].id };
    }

    const errorMessage = data.error?.message || 'WhatsApp yuborishda xatolik';
    logger.error(`WhatsApp send failed to ${to}: ${JSON.stringify(data)}`);
    return { success: false, error: errorMessage };
  } catch (error: any) {
    logger.error(`WhatsApp send error to ${to}: ${error.message}`);
    return { success: false, error: error.message };
  }
}

export async function sendBulkWhatsApp(
  recipients: Array<{ phone: string; templateName: string; bodyParams?: string[] }>
): Promise<{ sent: number; failed: number }> {
  let sent = 0;
  let failed = 0;

  for (const { phone, templateName, bodyParams } of recipients) {
    const result = await sendWhatsAppTemplate(phone, templateName, bodyParams);
    if (result.success) sent++;
    else failed++;
  }

  return { sent, failed };
}
