import { query } from '../../config/database';
import { env } from '../../config/env';
import { sendTelegramReminder, sendTelegramMessage } from '../telegram-bot/bot.service';
import { sendSMS } from '../../utils/sms';
import { sendWhatsAppTemplate } from '../../utils/whatsapp';
import { logger } from '../../utils/logger';
import { escapeHtml } from '../../utils/html';

export class RemindersService {
  async list(ownerId: string, filters: { status?: string; customer_id?: string; page?: number; limit?: number }) {
    const { status, customer_id, page = 1, limit = 20 } = filters;
    const offset = (page - 1) * limit;
    const params: any[] = [ownerId];
    let paramCount = 2;

    let sql = `
      SELECT r.*, c.name as customer_name, c.phone as customer_phone,
        t.amount as debt_amount
      FROM reminders r
      JOIN customers c ON c.id = r.customer_id
      LEFT JOIN transactions t ON t.id = r.debt_id
      WHERE r.owner_id = $1
    `;

    if (status && status !== 'all') {
      sql += ` AND r.status = $${paramCount}`;
      params.push(status);
      paramCount++;
    }

    if (customer_id) {
      sql += ` AND r.customer_id = $${paramCount}`;
      params.push(customer_id);
      paramCount++;
    }

    sql += ` ORDER BY r.scheduled_time DESC LIMIT $${paramCount} OFFSET $${paramCount + 1}`;
    params.push(limit, offset);

    const result = await query(sql, params);

    const countParams: any[] = [ownerId];
    let countSql = 'SELECT COUNT(*) FROM reminders WHERE owner_id = $1';
    if (status && status !== 'all') {
      countSql += ' AND status = $2';
      countParams.push(status);
    }
    const countResult = await query(countSql, countParams);

    return {
      reminders: result.rows,
      total: parseInt(countResult.rows[0].count),
      page,
      limit,
    };
  }

  async create(ownerId: string, data: {
    debt_id?: string;
    customer_id: string;
    channel: string;
    message: string;
    scheduled_time: string;
  }) {
    // Verify customer belongs to owner
    const customerCheck = await query(
      'SELECT id FROM customers WHERE id = $1 AND owner_id = $2 AND deleted_at IS NULL',
      [data.customer_id, ownerId]
    );

    if (customerCheck.rows.length === 0) {
      throw Object.assign(new Error('Mijoz topilmadi'), { statusCode: 404 });
    }

    const result = await query(
      `INSERT INTO reminders (owner_id, debt_id, customer_id, channel, message, scheduled_time)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING *`,
      [ownerId, data.debt_id || null, data.customer_id, data.channel, data.message, data.scheduled_time]
    );

    return result.rows[0];
  }

  async quickSend(ownerId: string, customerId: string, customMessage?: string) {
    const customerData = await query(
      `SELECT c.id, c.name, c.phone, c.total_debt,
              dtl.telegram_id as customer_telegram_id, dtl.chat_id as customer_chat_id,
              p.telegram_id as owner_telegram_id, p.full_name as owner_name
       FROM customers c
       JOIN profiles p ON p.id = c.owner_id
       LEFT JOIN debtor_telegram_links dtl ON dtl.customer_id = c.id AND dtl.owner_id = c.owner_id
       WHERE c.id = $1 AND c.owner_id = $2 AND c.deleted_at IS NULL`,
      [customerId, ownerId]
    );

    if (customerData.rows.length === 0) {
      throw Object.assign(new Error('Mijoz topilmadi'), { statusCode: 404 });
    }

    const customer = customerData.rows[0];
    const telegramId = customer.customer_telegram_id || customer.customer_chat_id;

    if (!telegramId) {
      throw Object.assign(new Error('Mijozning Telegram ID topilmadi. Avval bot orqali ulaning.'), { statusCode: 400 });
    }

    const message = customMessage || `Assalomu alaykum, ${escapeHtml(customer.name)}! ${escapeHtml(customer.owner_name || 'Do\'konchi')} sizga eslatma yubormoqda: sizning ${new Intl.NumberFormat('uz-UZ').format(customer.total_debt)} so'm qarzdorligingiz mavjud. Iltimos, imkon qadar tezroq to'lang.`;

    await sendTelegramMessage(telegramId, message);

    await query(
      `INSERT INTO reminders (owner_id, customer_id, channel, message, scheduled_time, status, sent_at)
       VALUES ($1, $2, 'telegram', $3, NOW(), 'sent', NOW())`,
      [ownerId, customerId, message]
    );

    return { sent: true, channel: 'telegram', customer_name: customer.name };
  }

  async send(ownerId: string, reminderId: string) {
    const reminderData = await query(
      `SELECT r.*, c.phone as customer_phone, c.name as customer_name,
              dtl.telegram_id as customer_telegram_id, dtl.chat_id as customer_chat_id,
              p.telegram_id as owner_telegram_id
       FROM reminders r
       JOIN customers c ON c.id = r.customer_id
       JOIN profiles p ON p.id = r.owner_id
       LEFT JOIN debtor_telegram_links dtl ON dtl.customer_id = c.id AND dtl.owner_id = r.owner_id
       WHERE r.id = $1 AND r.owner_id = $2 AND r.status = 'pending'`,
      [reminderId, ownerId]
    );

    if (reminderData.rows.length === 0) {
      throw Object.assign(new Error('Eslatma topilmadi yoki allaqachon yuborilgan'), { statusCode: 404 });
    }

    const reminder = reminderData.rows[0];
    let sent = false;

    switch (reminder.channel) {
      case 'telegram': {
        const telegramId = reminder.customer_telegram_id || reminder.customer_chat_id || reminder.owner_telegram_id;
        if (telegramId) {
          await sendTelegramReminder(telegramId, reminder.message, reminder.id);
          sent = true;
        } else {
          throw Object.assign(new Error('Telegram ID topilmadi. Mijoz bot bilan bog\'lanmagan.'), { statusCode: 400 });
        }
        break;
      }
      case 'sms': {
        const phone = reminder.customer_phone;
        if (!phone) {
          throw Object.assign(new Error('Mijozning telefon raqami yo\'q'), { statusCode: 400 });
        }
        const smsResult = await sendSMS(phone, reminder.message);
        if (!smsResult.success) {
          throw Object.assign(new Error('SMS yuborishda xatolik'), { statusCode: 502 });
        }
        sent = true;
        break;
      }
      case 'whatsapp': {
        const phone = reminder.customer_phone;
        if (!phone) {
          throw Object.assign(new Error('Mijozning telefon raqami yo\'q'), { statusCode: 400 });
        }
        const templateName = env.WHATSAPP_TEMPLATE_REMINDER;
        if (!templateName) {
          throw Object.assign(new Error('WhatsApp template sozlanmagan (WHATSAPP_TEMPLATE_REMINDER)'), { statusCode: 400 });
        }
        const waResult = await sendWhatsAppTemplate(phone, templateName, [reminder.customer_name, reminder.message]);
        if (!waResult.success) {
          throw Object.assign(new Error(`WhatsApp yuborishda xatolik: ${waResult.error}`), { statusCode: 502 });
        }
        sent = true;
        break;
      }
      default:
        throw Object.assign(new Error(`"${reminder.channel}" kanali hali qo'llab-quvvatlanmaydi`), { statusCode: 400 });
    }

    if (sent) {
      const result = await query(
        `UPDATE reminders SET status = 'sent', sent_at = NOW()
         WHERE id = $1 AND owner_id = $2
         RETURNING *`,
        [reminderId, ownerId]
      );
      return result.rows[0];
    }
  }

  async cancel(ownerId: string, reminderId: string) {
    const result = await query(
      `UPDATE reminders SET status = 'cancelled'
       WHERE id = $1 AND owner_id = $2 AND status = 'pending'
       RETURNING *`,
      [reminderId, ownerId]
    );

    if (result.rows.length === 0) {
      throw Object.assign(new Error('Eslatma topilmadi yoki bekor qilib bo\'lmaydi'), { statusCode: 404 });
    }

    return result.rows[0];
  }

  async delete(ownerId: string, reminderId: string) {
    const result = await query(
      'DELETE FROM reminders WHERE id = $1 AND owner_id = $2 RETURNING id',
      [reminderId, ownerId]
    );

    if (result.rows.length === 0) {
      throw Object.assign(new Error('Eslatma topilmadi'), { statusCode: 404 });
    }
  }
}
