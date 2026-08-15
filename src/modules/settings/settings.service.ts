import { query, transaction } from '../../config/database';
import { hashPassword, comparePassword } from '../../utils/hash';
import { getRates } from '../currency/currency.service';
import { encryptNumber, isEncrypted } from '../../utils/encryption';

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

    let converted: { from: string; to: string; rate: number } | null = null;

    if (data.currency) {
      const current = await query('SELECT currency FROM profiles WHERE id = $1', [userId]);
      const fromCurrency: string = current.rows[0]?.currency || 'UZS';
      if (fromCurrency !== data.currency) {
        converted = await this.convertAllAmounts(userId, fromCurrency, data.currency);
      }
    }

    values.push(userId);
    const result = await query(
      `UPDATE profiles SET ${fields.join(', ')} WHERE id = $${paramCount}
       RETURNING id, email, full_name, phone, role, language, business_name, tax_number, currency, theme, reminder_enabled, reminder_time`,
      values
    );

    return { ...result.rows[0], converted };
  }

  /**
   * Convert every amount-bearing record owned by the user from one currency to
   * another when the profile currency changes. Runs in a single transaction so
   * a failure leaves the data untouched. Encrypted transaction amounts are
   * re-encrypted with the converted value. Returns the applied conversion rate.
   */
  private async convertAllAmounts(ownerId: string, fromCurrency: string, toCurrency: string) {
    const rates = await getRates();
    const fromRate = rates.rates[fromCurrency as keyof typeof rates.rates];
    const toRate = rates.rates[toCurrency as keyof typeof rates.rates];

    if (!fromRate || !toRate) {
      throw Object.assign(
        new Error(`Qo'llab-quvvatlanmaydigan valyuta: ${fromCurrency}/${toCurrency}`),
        { statusCode: 400 }
      );
    }

    const rate = toRate / fromRate;
    const round2 = (value: number) => Math.max(0.01, Math.round(value * 100) / 100);
    const DEC = (col: string) => `GREATEST(0.01, ROUND(${col} * ${rate}, 2))`;
    const BIG = (col: string) => `GREATEST(1, ROUND(${col} * ${rate}))`;

    await transaction(async (client) => {
      const txs = await client.query(
        'SELECT id, amount, amount_encrypted FROM transactions WHERE owner_id = $1',
        [ownerId]
      );

      for (const tx of txs.rows) {
        const newAmount = round2(parseFloat(tx.amount) * rate);
        if (isEncrypted(tx.amount_encrypted)) {
          await client.query(
            'UPDATE transactions SET amount = $1, amount_encrypted = $2 WHERE id = $3',
            [newAmount, encryptNumber(newAmount, ownerId), tx.id]
          );
        } else {
          await client.query('UPDATE transactions SET amount = $1 WHERE id = $2', [newAmount, tx.id]);
        }
      }

      await client.query(
        `UPDATE installment_contracts SET
          original_price = ${DEC('original_price')},
          markup_amount = ${DEC('markup_amount')},
          total_price = ${DEC('total_price')},
          down_payment = ${DEC('down_payment')},
          remaining_amount = ${DEC('remaining_amount')},
          installment_amount = ${DEC('installment_amount')}
         WHERE owner_id = $1`,
        [ownerId]
      );

      await client.query(
        `UPDATE installment_payments SET amount = ${DEC('amount')}, paid_amount = ${DEC('paid_amount')}
         WHERE owner_id = $1`,
        [ownerId]
      );

      await client.query(
        `UPDATE obligations SET amount = ${BIG('amount')} WHERE owner_id = $1`,
        [ownerId]
      );
      await client.query(
        `UPDATE obligation_payments SET amount = ${BIG('amount')} WHERE owner_id = $1`,
        [ownerId]
      );
      await client.query(
        `UPDATE pending_ai_actions SET amount = ${BIG('amount')} WHERE owner_id = $1`,
        [ownerId]
      );

      await client.query(
        `UPDATE customer_insights SET
          total_debt_amount = ${DEC('total_debt_amount')},
          total_paid_amount = ${DEC('total_paid_amount')}
         WHERE owner_id = $1`,
        [ownerId]
      );
    });

    return { from: fromCurrency, to: toCurrency, rate };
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
