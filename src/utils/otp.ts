import crypto from 'crypto';
import { query } from '../config/database';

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
