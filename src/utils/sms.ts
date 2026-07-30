import { env } from '../config/env';
import { logger } from './logger';

let authToken: string | null = null;
let tokenExpiry: number = 0;

const ESKIZ_BASE_URL = 'https://notify.eskiz.uz/api';

async function getAuthToken(): Promise<string> {
  if (authToken && Date.now() < tokenExpiry) {
    return authToken;
  }

  const response = await fetch(`${ESKIZ_BASE_URL}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: env.ESKIZ_EMAIL,
      password: env.ESKIZ_PASSWORD,
    }),
  });

  if (!response.ok) {
    throw Object.assign(new Error('Eskiz autentifikatsiya xatosi'), { statusCode: 502 });
  }

  const data = await response.json() as { data: { token: string } };
  authToken = data.data.token;
  tokenExpiry = Date.now() + 29 * 24 * 60 * 60 * 1000; // 29 days

  return authToken!;
}

export async function sendSMS(phone: string, message: string): Promise<{ success: boolean; messageId?: string }> {
  if (!env.ESKIZ_EMAIL || !env.ESKIZ_PASSWORD) {
    logger.warn('Eskiz SMS credentials not configured, skipping SMS send');
    return { success: false };
  }

  // Normalize phone: remove +, spaces, ensure starts with 998
  let normalizedPhone = phone.replace(/[\s\-\+\(\)]/g, '');
  if (normalizedPhone.startsWith('8') && normalizedPhone.length === 9) {
    normalizedPhone = '998' + normalizedPhone;
  }
  if (!normalizedPhone.startsWith('998')) {
    normalizedPhone = '998' + normalizedPhone;
  }

  try {
    const token = await getAuthToken();

    const response = await fetch(`${ESKIZ_BASE_URL}/message/sms/send`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        mobile_phone: normalizedPhone,
        message,
        from: env.ESKIZ_SENDER_ID || '4546',
      }),
    });

    const data = await response.json() as { status: string; id?: string };

    if (response.ok && data.status === 'waiting') {
      logger.info(`SMS sent to ${normalizedPhone}, message_id: ${data.id}`);
      return { success: true, messageId: data.id };
    }

    logger.error(`SMS send failed to ${normalizedPhone}: ${JSON.stringify(data)}`);
    return { success: false };
  } catch (error: any) {
    logger.error(`SMS send error to ${normalizedPhone}: ${error.message}`);
    return { success: false };
  }
}

export async function sendBulkSMS(
  recipients: Array<{ phone: string; message: string }>
): Promise<{ sent: number; failed: number }> {
  let sent = 0;
  let failed = 0;

  for (const { phone, message } of recipients) {
    const result = await sendSMS(phone, message);
    if (result.success) sent++;
    else failed++;
  }

  return { sent, failed };
}
