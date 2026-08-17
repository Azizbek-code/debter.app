import { query } from '../../config/database';
import { sendTelegramPhoto } from '../telegram-bot/bot.service';
import { escapeHtml } from '../../utils/html';

export class ReceiptsService {
  async sendReceipt(ownerId: string, customerId: string, message: string | undefined, photo: Buffer) {
    const customerData = await query(
      `SELECT c.id, c.name,
              p.full_name as owner_name, p.business_name,
              dtl.telegram_id as customer_telegram_id, dtl.chat_id as customer_chat_id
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
    const chatId = customer.customer_chat_id || customer.customer_telegram_id;

    if (!chatId) {
      throw Object.assign(new Error('Mijoz Telegram botga ulanmagan'), { statusCode: 400 });
    }

    const shopName = customer.business_name || customer.owner_name || "Do'kon";
    const caption = `🧾 <b>${escapeHtml(shopName)}</b>\n\n${escapeHtml(message || 'Rasmiy chek')}\n\n— Debter AI orqali avtomatik yaratildi`;

    await sendTelegramPhoto(chatId, photo, caption);

    await query(
      `INSERT INTO reminders (owner_id, customer_id, channel, message, scheduled_time, status, sent_at)
       VALUES ($1, $2, 'telegram', $3, NOW(), 'sent', NOW())`,
      [ownerId, customerId, message || `Rasmiy chek yuborildi (${shopName})`]
    );

    return { sent: true, channel: 'telegram', customer_name: customer.name };
  }
}
