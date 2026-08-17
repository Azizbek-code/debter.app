import { env } from '../../config/env';
import { logger } from '../../utils/logger';
import { escapeHtml } from '../../utils/html';

const BOT_TOKEN = env.TELEGRAM_BOT_TOKEN;
const TELEGRAM_API = `https://api.telegram.org/bot${BOT_TOKEN}`;

interface InlineKeyboardButton {
  text: string;
  callback_data?: string;
  url?: string;
  web_app?: { url: string };
}

interface SendMessageOptions {
  parse_mode?: 'HTML' | 'Markdown' | 'MarkdownV2';
  reply_markup?: {
    inline_keyboard?: InlineKeyboardButton[][];
    keyboard?: Array<Array<{ text: string; request_contact?: boolean }>>;
    resize_keyboard?: boolean;
    one_time_keyboard?: boolean;
    remove_keyboard?: boolean;
  };
}

async function telegramRequest(method: string, body: Record<string, any>): Promise<any> {
  const response = await fetch(`${TELEGRAM_API}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

  const data: any = await response.json();

  if (!data.ok) {
    const error = Object.assign(
      new Error(`Telegram API error: ${data.description || 'Unknown error'}`),
      { statusCode: response.status, telegramError: data }
    );
    throw error;
  }

  return data.result;
}

/**
 * Send a text message to a Telegram chat
 */
export async function sendTelegramMessage(
  chatId: string,
  text: string,
  options?: SendMessageOptions
): Promise<any> {
  if (!BOT_TOKEN) {
    logger.warn('Telegram bot token not configured, skipping message send');
    return null;
  }

  try {
    const result = await telegramRequest('sendMessage', {
      chat_id: chatId,
      text,
      parse_mode: options?.parse_mode || 'HTML',
      ...(options?.reply_markup && { reply_markup: options.reply_markup }),
    });

    logger.info(`Telegram message sent to chat ${chatId}`);
    return result;
  } catch (error: any) {
    logger.error(`Failed to send Telegram message to ${chatId}: ${error.message}`);
    throw error;
  }
}

/**
 * Send a reminder message with inline buttons (Paid / Later)
 */
export async function sendTelegramReminder(
  telegramId: string,
  message: string,
  reminderId?: string
): Promise<any> {
  if (!BOT_TOKEN) {
    logger.warn('Telegram bot token not configured, skipping reminder send');
    return null;
  }

  const inlineKeyboard: InlineKeyboardButton[][] = [];

  if (reminderId) {
    inlineKeyboard.push([
      { text: '✅ To\'landi', callback_data: `reminder_paid:${reminderId}` },
      { text: '🔄 Yana eslatma', callback_data: `reminder_later:${reminderId}` },
    ]);
  }

  try {
    const result = await telegramRequest('sendMessage', {
      chat_id: telegramId,
      text: `📋 <b>Eslatma</b>\n\n${escapeHtml(message)}`,
      parse_mode: 'HTML',
      ...(inlineKeyboard.length > 0 && {
        reply_markup: { inline_keyboard: inlineKeyboard },
      }),
    });

    logger.info(`Telegram reminder sent to ${telegramId}`);
    return result;
  } catch (error: any) {
    logger.error(`Failed to send Telegram reminder to ${telegramId}: ${error.message}`);
    throw error;
  }
}

/**
 * Send a photo to a Telegram chat (multipart/form-data).
 * Used to deliver the automatically generated digital receipt to a linked customer.
 */
export async function sendTelegramPhoto(
  chatId: string,
  photo: Buffer,
  caption?: string,
  options?: SendMessageOptions
): Promise<any> {
  if (!BOT_TOKEN) {
    logger.warn('Telegram bot token not configured, skipping photo send');
    return null;
  }

  try {
    const form = new FormData();
    form.append('chat_id', String(chatId));
    form.append('photo', new Blob([photo], { type: 'image/png' }), 'receipt.png');
    if (caption) form.append('caption', caption);
    form.append('parse_mode', options?.parse_mode || 'HTML');

    const response = await fetch(`${TELEGRAM_API}/sendPhoto`, {
      method: 'POST',
      body: form,
    });

    const data: any = await response.json();

    if (!data.ok) {
      throw Object.assign(
        new Error(`Telegram API error: ${data.description || 'Unknown error'}`),
        { statusCode: response.status, telegramError: data }
      );
    }

    logger.info(`Telegram photo sent to chat ${chatId}`);
    return data.result;
  } catch (error: any) {
    logger.error(`Failed to send Telegram photo to ${chatId}: ${error.message}`);
    throw error;
  }
}

/**
 * Edit a previously sent message (used to update inline-keyboard cards in place)
 */
export async function editTelegramMessage(
  chatId: string,
  messageId: number,
  text: string,
  options?: SendMessageOptions
): Promise<any> {
  if (!BOT_TOKEN) return null;

  try {
    const result = await telegramRequest('editMessageText', {
      chat_id: chatId,
      message_id: messageId,
      text,
      parse_mode: options?.parse_mode || 'HTML',
      ...(options?.reply_markup && { reply_markup: options.reply_markup }),
    });

    logger.info(`Telegram message ${messageId} edited in chat ${chatId}`);
    return result;
  } catch (error: any) {
    logger.error(`Failed to edit Telegram message ${messageId} in ${chatId}: ${error.message}`);
    throw error;
  }
}

/**
 * Answer a callback query (acknowledge button press)
 */
export async function answerCallbackQuery(
  callbackQueryId: string,
  text?: string
): Promise<any> {
  if (!BOT_TOKEN) return null;

  return telegramRequest('answerCallbackQuery', {
    callback_query_id: callbackQueryId,
    text: text || '',
  });
}

/**
 * Download a file from Telegram servers
 */
export async function downloadTelegramFile(fileId: string): Promise<Buffer> {
  if (!BOT_TOKEN) {
    throw Object.assign(new Error('Telegram bot token not configured'), { statusCode: 500 });
  }

  // Get file path
  const fileInfo = await telegramRequest('getFile', { file_id: fileId });
  const filePath = fileInfo.file_path;

  // Download file
  const fileUrl = `https://api.telegram.org/file/bot${BOT_TOKEN}/${filePath}`;
  const response = await fetch(fileUrl);

  if (!response.ok) {
    throw Object.assign(
      new Error(`Failed to download Telegram file: ${response.statusText}`),
      { statusCode: response.status }
    );
  }

  const arrayBuffer = await response.arrayBuffer();
  return Buffer.from(arrayBuffer);
}

/**
 * Set webhook URL for the bot
 */
export async function setWebhook(webhookUrl: string): Promise<any> {
  if (!BOT_TOKEN) {
    logger.warn('Telegram bot token not configured, skipping webhook setup');
    return null;
  }

  try {
    const result = await telegramRequest('setWebhook', {
      url: webhookUrl,
      allowed_updates: ['message', 'callback_query', 'my_chat_member'],
    });

    logger.info(`Telegram webhook set to: ${webhookUrl}`);
    return result;
  } catch (error: any) {
    logger.error(`Failed to set Telegram webhook: ${error.message}`);
    throw error;
  }
}
