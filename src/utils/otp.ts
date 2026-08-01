import crypto from 'crypto';
import { query } from '../config/database';
import { sendSMS } from './sms';
import { logger } from './logger';

export function generateOTP(): string {
  return crypto.randomInt(100000, 999999).toString();
}

export async function saveOTP(email: string, code: string): Promise<void> {
  const expiresAt = new Date(Date.now() + 5 * 60 * 1000); // 5 minutes
  await query(
    `INSERT INTO otp_codes (email, code, expires_at, used)
     VALUES ($1, $2, $3, false)
     ON CONFLICT (email) DO UPDATE SET code = $2, expires_at = $3, used = false`,
    [email, code, expiresAt]
  );
}

export async function savePhoneOTP(phone: string, code: string): Promise<void> {
  const expiresAt = new Date(Date.now() + 5 * 60 * 1000);
  await query(
    `INSERT INTO otp_codes (email, code, expires_at, used)
     VALUES ($1, $2, $3, false)
     ON CONFLICT (email) DO UPDATE SET code = $2, expires_at = $3, used = false`,
    [phone, code, expiresAt]
  );
}

export async function sendPhoneOTP(phone: string): Promise<boolean> {
  const code = generateOTP();
  await savePhoneOTP(phone, code);

  const message = `Debter: Tasdiqlash kodingiz: ${code}. 5 daqiqa ichida kuchli.`;
  const result = await sendSMS(phone, message);

  if (!result.success) {
    logger.error(`Failed to send SMS OTP to ${phone}`);
  }

  return result.success;
}

export async function verifyOTP(email: string, code: string): Promise<boolean> {
  const result = await query(
    `UPDATE otp_codes
     SET used = true
     WHERE email = $1 AND code = $2 AND expires_at > NOW() AND used = false
     RETURNING email`,
    [email, code]
  );
  return result.rowCount! > 0;
}

export async function verifyPhoneOTP(phone: string, code: string): Promise<boolean> {
  return verifyOTP(phone, code);
}
