import { query } from '../../config/database';
import { hashPassword, comparePassword } from '../../utils/hash';

export class SettingsService {
  async getFullProfile(userId: string) {
    const result = await query(
      `SELECT id, email, full_name, phone, role, language, business_name,
              logo_url, tax_number, telegram_id, currency, theme, reminder_enabled,
              reminder_time, created_at, updated_at
       FROM profiles WHERE id = $1`,
      [userId]
    );

    if (result.rows.length === 0) {
      throw Object.assign(new Error('Foydalanuvchi topilmadi'), { statusCode: 404 });
    }

    return result.rows[0];
  }

  async updatePreferences(userId: string, data: {
    full_name?: string;
    phone?: string;
    business_name?: string;
    tax_number?: string;
    language?: string;
    currency?: string;
    theme?: string;
    reminder_enabled?: boolean;
    reminder_time?: string;
  }) {
    const fields: string[] = [];
    const values: any[] = [];
    let paramCount = 1;

    const allowedFields = ['full_name', 'phone', 'business_name', 'tax_number', 'language', 'currency', 'theme', 'reminder_enabled', 'reminder_time'];

    for (const [key, value] of Object.entries(data)) {
      if (allowedFields.includes(key) && value !== undefined) {
        fields.push(`${key} = $${paramCount}`);
        values.push(value);
        paramCount++;
      }
    }

    if (fields.length === 0) {
      return this.getFullProfile(userId);
    }

    values.push(userId);
    const result = await query(
      `UPDATE profiles SET ${fields.join(', ')} WHERE id = $${paramCount}
       RETURNING id, email, full_name, phone, role, language, business_name, tax_number, currency, theme, reminder_enabled, reminder_time`,
      values
    );

    return result.rows[0];
  }

  async changePassword(userId: string, currentPassword: string, newPassword: string) {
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

  async updateLogo(userId: string, logoUrl: string) {
    await query('UPDATE profiles SET logo_url = $1 WHERE id = $2', [logoUrl, userId]);
    return { logo_url: logoUrl };
  }
}
