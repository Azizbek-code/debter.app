import { query } from '../config/database';
import { env } from '../config/env';
import { sendTelegramMessage } from '../modules/telegram-bot/bot.service';
import { sendSMS } from './sms';
import { sendWhatsAppTemplate } from './whatsapp';
import { logger } from './logger';
import { escapeHtml } from './html';

interface NotifyDebtorParams {
  ownerId: string;
  customerId: string;
  amount: number;
  type: 'debt' | 'payment';
  description?: string;
}

export async function notifyDebtorOnTransaction(params: NotifyDebtorParams): Promise<void> {
  const { ownerId, customerId, amount, type, description } = params;

  try {
    const customerData = await query(
      `SELECT c.name, c.phone,
              p.full_name as shop_name, p.business_name,
              dtl.chat_id as telegram_chat_id, dtl.telegram_id
       FROM customers c
       JOIN profiles p ON p.id = $1
       LEFT JOIN debtor_telegram_links dtl ON dtl.customer_id = c.id AND dtl.owner_id = $1
       WHERE c.id = $2 AND c.owner_id = $1`,
      [ownerId, customerId]
    );

    if (customerData.rows.length === 0) return;

    const customer = customerData.rows[0];
    const shopName = customer.business_name || customer.shop_name;
    const formattedAmount = new Intl.NumberFormat('uz-UZ').format(amount) + ' UZS';

    let message: string;
    if (type === 'debt') {
      message = `📋 <b>${escapeHtml(shopName)}</b>\n\n` +
        `Sizga yangi qarz yozildi:\n` +
        `💰 Summa: <b>${formattedAmount}</b>\n` +
        (description ? `📝 Izoh: ${description}\n` : '') +
        `\n/mening_qarzim — Barcha qarzlaringizni ko'rish`;
    } else {
      message = `✅ <b>${escapeHtml(shopName)}</b>\n\n` +
        `To'lov qayd etildi:\n` +
        `💰 Summa: <b>${formattedAmount}</b>\n` +
        (description ? `📝 Izoh: ${description}\n` : '') +
        `\nRahmat! /mening_qarzim — Qoldiqni ko'rish`;
    }

    // Telegram orqali xabar
    const chatId = customer.telegram_chat_id || customer.telegram_id;
    if (chatId) {
      await sendTelegramMessage(chatId, message).catch((err: any) => {
        logger.warn(`Failed to notify debtor via Telegram (${chatId}): ${err.message}`);
      });
      return;
    }

    // SMS orqali xabar (Telegram yo'q bo'lsa)
    if (customer.phone) {
      const templateName = type === 'debt'
        ? env.WHATSAPP_TEMPLATE_DEBT
        : env.WHATSAPP_TEMPLATE_PAYMENT;

      if (templateName) {
        const waResult = await sendWhatsAppTemplate(
          customer.phone,
          templateName,
          [shopName, formattedAmount, description || '']
        ).catch((err: any) => {
          logger.warn(`Failed to notify debtor via WhatsApp (${customer.phone}): ${err.message}`);
          return { success: false, error: err.message };
        });

        if (waResult.success) return;
      }

      const smsText = type === 'debt'
        ? `${shopName}: Sizga ${formattedAmount} qarz yozildi. ${description || ''}`
        : `${shopName}: ${formattedAmount} to'lov qayd etildi. Rahmat!`;

      await sendSMS(customer.phone, smsText).catch((err: any) => {
        logger.warn(`Failed to notify debtor via SMS (${customer.phone}): ${err.message}`);
      });
    }
  } catch (error: any) {
    logger.error(`Error notifying debtor: ${error.message}`);
  }
}

export async function notifyDebtorInvite(params: {
  ownerId: string;
  customerId: string;
  customerName: string;
  customerPhone?: string;
}): Promise<{ channel: string; success: boolean }> {
  const { ownerId, customerId, customerName, customerPhone } = params;

  try {
    const owner = await query(
      'SELECT full_name, business_name FROM profiles WHERE id = $1',
      [ownerId]
    );

    if (owner.rows.length === 0) return { channel: 'none', success: false };

    const shopName = owner.rows[0].business_name || owner.rows[0].full_name;
    const botUsername = env.TELEGRAM_BOT_USERNAME || 'debteraibot';
    const deepLink = `https://t.me/${botUsername}?start=shop_${ownerId}`;

    if (customerPhone) {
      const waTemplate = env.WHATSAPP_TEMPLATE_INVITE;

      if (waTemplate) {
        const waResult = await sendWhatsAppTemplate(customerPhone, waTemplate, [shopName, deepLink]);
        if (waResult.success) return { channel: 'whatsapp', success: true };
      }

      const smsMessage = `${shopName} sizni Debter tizimiga taklif qilmoqda. ` +
        `Qarzlaringizni ko'rish uchun: ${deepLink}`;

      const result = await sendSMS(customerPhone, smsMessage);
      return { channel: 'sms', success: result.success };
    }

    return { channel: 'none', success: false };
  } catch (error: any) {
    logger.error(`Error sending debtor invite: ${error.message}`);
    return { channel: 'none', success: false };
  }
}
