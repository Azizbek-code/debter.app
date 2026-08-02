import crypto from 'crypto';
import { query } from '../../config/database';
import { env } from '../../config/env';
import { hashPassword, comparePassword } from '../../utils/hash';
import { generateAccessToken, generateRefreshToken, verifyRefreshToken } from '../../utils/jwt';
import { generateOTP, saveOTP, verifyOTP, sendPhoneOTP, verifyPhoneOTP } from '../../utils/otp';
import { sendOTPEmail, sendPasswordResetEmail } from '../../utils/email';
import { Profile, AuthTokens, TelegramLoginData } from './auth.types';
import { logger } from '../../utils/logger';

export class AuthService {
  async register(data: {
    email: string;
    password: string;
    full_name: string;
    phone?: string;
    role?: string;
    language?: string;
  }): Promise<{ user: Partial<Profile>; tokens: AuthTokens }> {
    const existing = await query('SELECT id FROM profiles WHERE email = $1', [data.email]);
    if (existing.rows.length > 0) {
      throw Object.assign(new Error('Bu email allaqachon ro\'yxatdan o\'tgan'), { statusCode: 409 });
    }

    const password_hash = await hashPassword(data.password);

    const result = await query(
      `INSERT INTO profiles (email, password_hash, full_name, phone, role, language, encryption_enabled)
       VALUES ($1, $2, $3, $4, $5, $6, false)
       RETURNING id, email, full_name, phone, role, language, created_at`,
      [data.email, password_hash, data.full_name, data.phone || null, data.role || 'shop_owner', data.language || 'ru']
    );

    const user = result.rows[0];
    const tokens = this.generateTokens(user.id, user.role);

    await query('UPDATE profiles SET refresh_token = $1 WHERE id = $2', [tokens.refresh_token, user.id]);

    return { user, tokens };
  }

  async login(email: string, password: string): Promise<{ user: Partial<Profile>; tokens: AuthTokens }> {
    const result = await query(
      'SELECT id, email, password_hash, full_name, role, language, is_active FROM profiles WHERE email = $1',
      [email]
    );

    if (result.rows.length === 0) {
      throw Object.assign(new Error('Email yoki parol noto\'g\'ri'), { statusCode: 401 });
    }

    const user = result.rows[0];

    if (!user.is_active) {
      throw Object.assign(new Error('Hisob bloklangan'), { statusCode: 403 });
    }

    const isValid = await comparePassword(password, user.password_hash);
    if (!isValid) {
      throw Object.assign(new Error('Email yoki parol noto\'g\'ri'), { statusCode: 401 });
    }

    const tokens = this.generateTokens(user.id, user.role);
    await query('UPDATE profiles SET refresh_token = $1 WHERE id = $2', [tokens.refresh_token, user.id]);

    const { password_hash, ...userWithoutPassword } = user;
    return { user: userWithoutPassword, tokens };
  }

  async refreshToken(refreshToken: string): Promise<AuthTokens> {
    const payload = verifyRefreshToken(refreshToken);

    const result = await query(
      'SELECT id, role, refresh_token, is_active FROM profiles WHERE id = $1',
      [payload.userId]
    );

    if (result.rows.length === 0 || result.rows[0].refresh_token !== refreshToken) {
      throw Object.assign(new Error('Noto\'g\'ri refresh token'), { statusCode: 401 });
    }

    if (!result.rows[0].is_active) {
      throw Object.assign(new Error('Hisob bloklangan'), { statusCode: 403 });
    }

    const tokens = this.generateTokens(result.rows[0].id, result.rows[0].role);
    await query('UPDATE profiles SET refresh_token = $1 WHERE id = $2', [tokens.refresh_token, payload.userId]);

    return tokens;
  }

  async logout(userId: string): Promise<void> {
    await query('UPDATE profiles SET refresh_token = NULL WHERE id = $1', [userId]);
  }

  async requestOTP(email: string): Promise<void> {
    const result = await query('SELECT id FROM profiles WHERE email = $1', [email]);
    if (result.rows.length === 0) {
      throw Object.assign(new Error('Bu email ro\'yxatdan o\'tmagan'), { statusCode: 404 });
    }

    const code = generateOTP();
    await saveOTP(email, code);
    await sendOTPEmail(email, code);
  }

  async verifyOTPCode(email: string, code: string): Promise<{ user: Partial<Profile>; tokens: AuthTokens }> {
    const isValid = await verifyOTP(email, code);
    if (!isValid) {
      throw Object.assign(new Error('Noto\'g\'ri yoki muddati o\'tgan kod'), { statusCode: 400 });
    }

    const result = await query(
      'SELECT id, email, full_name, role, language FROM profiles WHERE email = $1',
      [email]
    );

    const user = result.rows[0];
    const tokens = this.generateTokens(user.id, user.role);
    await query('UPDATE profiles SET refresh_token = $1 WHERE id = $2', [tokens.refresh_token, user.id]);

    return { user, tokens };
  }

  async requestPhoneOTP(phone: string): Promise<void> {
    const normalizedPhone = this.normalizePhone(phone);
    const result = await query('SELECT id FROM profiles WHERE phone = $1', [normalizedPhone]);
    if (result.rows.length === 0) {
      throw Object.assign(new Error('Bu telefon raqam ro\'yxatdan o\'tmagan'), { statusCode: 404 });
    }

    const sent = await sendPhoneOTP(normalizedPhone);
    if (!sent) {
      throw Object.assign(new Error('SMS yuborishda xatolik'), { statusCode: 502 });
    }
  }

  async verifyPhoneOTPCode(phone: string, code: string): Promise<{ user: Partial<Profile>; tokens: AuthTokens }> {
    const normalizedPhone = this.normalizePhone(phone);
    const isValid = await verifyPhoneOTP(normalizedPhone, code);
    if (!isValid) {
      throw Object.assign(new Error('Noto\'g\'ri yoki muddati o\'tgan kod'), { statusCode: 400 });
    }

    const result = await query(
      'SELECT id, email, full_name, role, language, phone FROM profiles WHERE phone = $1',
      [normalizedPhone]
    );

    if (result.rows.length === 0) {
      throw Object.assign(new Error('Foydalanuvchi topilmadi'), { statusCode: 404 });
    }

    const user = result.rows[0];
    const tokens = this.generateTokens(user.id, user.role);
    await query('UPDATE profiles SET refresh_token = $1 WHERE id = $2', [tokens.refresh_token, user.id]);

    return { user, tokens };
  }

  async registerWithPhone(data: {
    phone: string;
    full_name: string;
    password?: string;
    role?: string;
    language?: string;
  }): Promise<{ success: boolean; message: string }> {
    const normalizedPhone = this.normalizePhone(data.phone);

    const existing = await query('SELECT id FROM profiles WHERE phone = $1', [normalizedPhone]);
    if (existing.rows.length > 0) {
      throw Object.assign(new Error('Bu telefon raqam allaqachon ro\'yxatdan o\'tgan'), { statusCode: 409 });
    }

    const sent = await sendPhoneOTP(normalizedPhone);
    if (!sent) {
      throw Object.assign(new Error('SMS yuborishda xatolik'), { statusCode: 502 });
    }

    return { success: true, message: 'Tasdiqlash kodi yuborildi' };
  }

  async confirmPhoneRegistration(data: {
    phone: string;
    code: string;
    full_name: string;
    password?: string;
    role?: string;
    language?: string;
  }): Promise<{ user: Partial<Profile>; tokens: AuthTokens }> {
    const normalizedPhone = this.normalizePhone(data.phone);

    const isValid = await verifyPhoneOTP(normalizedPhone, data.code);
    if (!isValid) {
      throw Object.assign(new Error('Noto\'g\'ri yoki muddati o\'tgan kod'), { statusCode: 400 });
    }

    const existing = await query('SELECT id FROM profiles WHERE phone = $1', [normalizedPhone]);
    if (existing.rows.length > 0) {
      throw Object.assign(new Error('Bu telefon raqam allaqachon ro\'yxatdan o\'tgan'), { statusCode: 409 });
    }

    const email = `phone_${normalizedPhone}@debter.app`;
    const password_hash = data.password
      ? await hashPassword(data.password)
      : await hashPassword(crypto.randomBytes(32).toString('hex'));

    const result = await query(
      `INSERT INTO profiles (email, password_hash, full_name, phone, role, language, encryption_enabled)
       VALUES ($1, $2, $3, $4, $5, $6, false)
       RETURNING id, email, full_name, phone, role, language, created_at`,
      [email, password_hash, data.full_name, normalizedPhone, data.role || 'shop_owner', data.language || 'uz']
    );

    const user = result.rows[0];
    const tokens = this.generateTokens(user.id, user.role);
    await query('UPDATE profiles SET refresh_token = $1 WHERE id = $2', [tokens.refresh_token, user.id]);

    return { user, tokens };
  }

  private normalizePhone(phone: string): string {
    let normalized = phone.replace(/[\s\-\+\(\)]/g, '');
    if (normalized.startsWith('8') && normalized.length === 9) {
      normalized = '998' + normalized;
    }
    if (!normalized.startsWith('998')) {
      normalized = '998' + normalized;
    }
    return normalized;
  }

  async telegramLogin(data: TelegramLoginData): Promise<{ user: Partial<Profile>; tokens: AuthTokens }> {
    this.verifyTelegramAuth(data);

    let result = await query('SELECT id, email, full_name, role, language FROM profiles WHERE telegram_id = $1', [
      data.id.toString(),
    ]);

    if (result.rows.length === 0) {
      const fullName = [data.first_name, data.last_name].filter(Boolean).join(' ');
      const email = `tg_${data.id}@debter.app`;

      result = await query(
        `INSERT INTO profiles (email, password_hash, full_name, telegram_id, role, encryption_enabled)
         VALUES ($1, $2, $3, $4, 'shop_owner', false)
         RETURNING id, email, full_name, role, language`,
        [email, await hashPassword(crypto.randomBytes(32).toString('hex')), fullName, data.id.toString()]
      );
    }

    const user = result.rows[0];
    const tokens = this.generateTokens(user.id, user.role);
    await query('UPDATE profiles SET refresh_token = $1 WHERE id = $2', [tokens.refresh_token, user.id]);

    return { user, tokens };
  }

  async getProfile(userId: string): Promise<Partial<Profile>> {
    const result = await query(
      `SELECT id, email, full_name, phone, role, language, business_name, logo_url,
              tax_number, telegram_id, currency, theme, created_at, updated_at
       FROM profiles WHERE id = $1`,
      [userId]
    );

    if (result.rows.length === 0) {
      throw Object.assign(new Error('Foydalanuvchi topilmadi'), { statusCode: 404 });
    }

    return result.rows[0];
  }

  async updateProfile(userId: string, data: Partial<Profile>): Promise<Partial<Profile>> {
    const fields: string[] = [];
    const values: any[] = [];
    let paramCount = 1;

    const allowedFields = ['full_name', 'phone', 'language', 'business_name', 'tax_number'];

    for (const [key, value] of Object.entries(data)) {
      if (allowedFields.includes(key) && value !== undefined) {
        fields.push(`${key} = $${paramCount}`);
        values.push(value);
        paramCount++;
      }
    }

    if (fields.length === 0) {
      return this.getProfile(userId);
    }

    values.push(userId);
    const result = await query(
      `UPDATE profiles SET ${fields.join(', ')} WHERE id = $${paramCount}
       RETURNING id, email, full_name, phone, role, language, business_name, tax_number, currency, theme`,
      values
    );

    return result.rows[0];
  }

  async changePassword(userId: string, currentPassword: string, newPassword: string): Promise<void> {
    const result = await query('SELECT password_hash FROM profiles WHERE id = $1', [userId]);

    if (result.rows.length === 0) {
      throw Object.assign(new Error('Foydalanuvchi topilmadi'), { statusCode: 404 });
    }

    const isValid = await comparePassword(currentPassword, result.rows[0].password_hash);
    if (!isValid) {
      throw Object.assign(new Error('Joriy parol noto\'g\'ri'), { statusCode: 400 });
    }

    const newHash = await hashPassword(newPassword);
    await query('UPDATE profiles SET password_hash = $1, refresh_token = NULL WHERE id = $2', [newHash, userId]);
  }

  async requestPasswordReset(email: string): Promise<void> {
    const result = await query('SELECT id FROM profiles WHERE email = $1', [email]);
    if (result.rows.length === 0) {
      return; // Don't reveal if email exists
    }

    const resetToken = crypto.randomBytes(32).toString('hex');
    const hashedToken = crypto.createHash('sha256').update(resetToken).digest('hex');
    const expires = new Date(Date.now() + 60 * 60 * 1000); // 1 hour

    await query(
      'UPDATE profiles SET password_reset_token = $1, password_reset_expires = $2 WHERE email = $3',
      [hashedToken, expires, email]
    );

    await sendPasswordResetEmail(email, resetToken);
  }

  async resetPassword(token: string, newPassword: string): Promise<void> {
    const hashedToken = crypto.createHash('sha256').update(token).digest('hex');

    const result = await query(
      'SELECT id FROM profiles WHERE password_reset_token = $1 AND password_reset_expires > NOW()',
      [hashedToken]
    );

    if (result.rows.length === 0) {
      throw Object.assign(new Error('Noto\'g\'ri yoki muddati o\'tgan token'), { statusCode: 400 });
    }

    const newHash = await hashPassword(newPassword);
    await query(
      `UPDATE profiles SET password_hash = $1, password_reset_token = NULL,
       password_reset_expires = NULL, refresh_token = NULL WHERE id = $2`,
      [newHash, result.rows[0].id]
    );
  }

  private generateTokens(userId: string, role: string): AuthTokens {
    return {
      access_token: generateAccessToken({ userId, role }),
      refresh_token: generateRefreshToken({ userId, role }),
    };
  }

  private verifyTelegramAuth(data: TelegramLoginData): void {
    const botToken = env.TELEGRAM_BOT_TOKEN;
    if (!botToken) {
      throw Object.assign(new Error('Telegram bot sozlanmagan'), { statusCode: 500 });
    }

    const { hash, ...checkData } = data;
    const checkString = Object.keys(checkData)
      .sort()
      .map((key) => `${key}=${(checkData as any)[key]}`)
      .join('\n');

    const secretKey = crypto.createHash('sha256').update(botToken).digest();
    const hmac = crypto.createHmac('sha256', secretKey).update(checkString).digest('hex');

    if (hmac !== hash) {
      throw Object.assign(new Error('Telegram autentifikatsiya noto\'g\'ri'), { statusCode: 401 });
    }

    const authAge = Math.floor(Date.now() / 1000) - data.auth_date;
    if (authAge > 86400) {
      throw Object.assign(new Error('Telegram autentifikatsiya muddati o\'tgan'), { statusCode: 401 });
    }
  }
}
