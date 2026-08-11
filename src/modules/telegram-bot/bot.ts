import { Express, Request, Response } from 'express';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { query } from '../../config/database';
import { env } from '../../config/env';
import { logger } from '../../utils/logger';
import { hashPassword } from '../../utils/hash';
import { chatCompletion } from '../ai/groq.client';
import { AIService, detectReportIntent, formatFinancialSummary } from '../ai/ai.service';
import { DashboardService } from '../dashboard/dashboard.service';
import { NotificationsService } from '../notifications/notifications.service';
import {
  sendTelegramMessage,
  sendTelegramReminder,
  answerCallbackQuery,
  downloadTelegramFile,
  editTelegramMessage,
  setWebhook,
} from './bot.service';

const aiService = new AIService();
const notificationsService = new NotificationsService();
const dashboardService = new DashboardService();

interface TelegramUpdate {
  update_id: number;
  message?: TelegramMessage;
  callback_query?: TelegramCallbackQuery;
}

interface TelegramMessage {
  message_id: number;
  from: { id: number; first_name: string; last_name?: string; username?: string };
  chat: { id: number; type: string };
  text?: string;
  voice?: { file_id: string; duration: number };
  contact?: { phone_number: string; first_name: string; last_name?: string; user_id?: number };
  date: number;
}

interface TelegramCallbackQuery {
  id: string;
  from: { id: number; first_name: string };
  message?: { chat: { id: number }; message_id: number };
  data?: string;
}

/**
 * Pending voice transaction awaiting user confirmation via inline keyboard.
 * Keyed by chat_id; callback data is too small to carry the full extraction.
 */
interface PendingVoiceAction {
  ownerTelegramId: string;
  messageId?: number;
  transcription: string;
  amount?: number;
  type?: 'debt' | 'payment';
  customerName?: string;
  matchedCustomerId?: string;
  matchedCustomerName?: string;
  candidates?: { id: string; name: string; phone?: string }[];
}

const pendingVoiceActions = new Map<string, PendingVoiceAction>();

/**
 * Set up Telegram Bot webhook handler
 */
export function setupTelegramBot(app: Express): void {
  if (!env.TELEGRAM_BOT_TOKEN) {
    logger.warn('TELEGRAM_BOT_TOKEN not set, Telegram bot disabled');
    return;
  }

  // Register webhook route
  app.post('/api/telegram/webhook', async (req: Request, res: Response) => {
    try {
      const update: TelegramUpdate = req.body;

      if (update.callback_query) {
        await handleCallbackQuery(update.callback_query);
      } else if (update.message) {
        await handleMessage(update.message);
      }

      res.sendStatus(200);
    } catch (error: any) {
      logger.error(`Telegram webhook error: ${error.message}`);
      // Always return 200 to Telegram to prevent retries
      res.sendStatus(200);
    }
  });

  // Set webhook URL if configured
  if (env.TELEGRAM_WEBHOOK_URL) {
    const webhookUrl = `${env.TELEGRAM_WEBHOOK_URL}/api/telegram/webhook`;
    setWebhook(webhookUrl).catch((err) => {
      logger.error(`Failed to set Telegram webhook: ${err.message}`);
    });
  }

  logger.info('Telegram bot webhook handler registered at /api/telegram/webhook');
}

/**
 * Handle incoming messages
 */
async function handleMessage(message: TelegramMessage): Promise<void> {
  const chatId = message.chat.id.toString();
  const text = message.text?.trim();

  // Handle contact sharing (registration)
  if (message.contact) {
    await handleContactMessage(message);
    return;
  }

  // Handle voice messages
  if (message.voice) {
    await handleVoiceMessage(message);
    return;
  }

  if (!text) return;

  // Handle commands
  if (text.startsWith('/')) {
    const command = text.split(' ')[0].split('@')[0].toLowerCase();

    switch (command) {
      case '/start':
        await handleStartCommand(message);
        break;
      case '/qarz':
        await handleDebtCommand(message);
        break;
      case '/mijozlar':
        await handleCustomersCommand(message);
        break;
      case '/mening_qarzim':
        await handleMyDebtCommand(message);
        break;
      case '/yordam':
        await handleHelpCommand(message);
        break;
      case '/register':
        await handleRegisterCommand(message);
        break;
      case '/hisobim':
        await handleMyAccountCommand(message);
        break;
      default:
        await sendTelegramMessage(chatId, 'Noma\'lum buyruq. /yordam buyrug\'ini yuboring.');
        break;
    }
    return;
  }

  // Handle regular text — forward to AI chat
  await handleTextMessage(message);
}

/**
 * /start command — welcome message, link account, or debtor portal via QR deep link
 * Deep link format: /start shop_<owner_uuid> — customer scans shop QR to see their debts
 */
async function handleStartCommand(message: TelegramMessage): Promise<void> {
  const chatId = message.chat.id.toString();
  const telegramId = message.from.id.toString();
  const firstName = message.from.first_name;
  const text = message.text || '';

  // Check for QR deep link: /start shop_<owner_id>
  const deepLinkMatch = text.match(/\/start\s+shop_(.+)/);
  if (deepLinkMatch) {
    await handleDebtorPortalLink(message, deepLinkMatch[1]);
    return;
  }

  // Check for personal portal deep link: /start debtor_<access_token>
  const tokenLinkMatch = text.match(/\/start\s+debtor_(.+)/);
  if (tokenLinkMatch) {
    await handleDebtorTokenLink(message, tokenLinkMatch[1]);
    return;
  }

  // Check if user already linked as shop owner
  const existing = await query(
    'SELECT id, full_name FROM profiles WHERE telegram_id = $1',
    [telegramId]
  );

  if (existing.rows.length > 0) {
    const webAppUrl = env.TELEGRAM_WEBAPP_URL || 'https://debter-tma.vercel.app/';
    await sendTelegramMessage(
      chatId,
      `Assalomu alaykum, <b>${existing.rows[0].full_name || firstName}</b>! 👋\n\n` +
      `Siz allaqachon Debter hisobingiz bilan bog'langansiz.\n\n` +
      `Buyruqlar:\n` +
      `/qarz — Umumiy qarz holati\n` +
      `/mijozlar — Eng ko'p qarzdorlar\n` +
      `/mening_qarzim — Sizning qarzlaringiz (mijoz sifatida)\n` +
      `/yordam — Yordam\n\n` +
      `Yoki menga savol yozing — AI yordamchi sifatida javob beraman.`,
      {
        reply_markup: {
          inline_keyboard: [
            [{ text: '📱 Debter ilovasini ochish', web_app: { url: webAppUrl } }],
          ],
        },
      }
    );
    return;
  }

  // Check if this telegram user is already linked as a debtor (customer)
  const debtorLink = await query(
    'SELECT id, owner_id FROM debtor_telegram_links WHERE telegram_id = $1',
    [telegramId]
  );

  if (debtorLink.rows.length > 0) {
    await sendTelegramMessage(
      chatId,
      `Assalomu alaykum, <b>${firstName}</b>! 👋\n\n` +
      `Siz qarzdor sifatida ro'yxatdan o'tgansiz.\n\n` +
      `/mening_qarzim — Qarzlaringizni ko'rish\n` +
      `/yordam — Yordam`,
      { reply_markup: debtorKeyboard() }
    );
    return;
  }

  // New user — ask for phone number to register
  await sendTelegramMessage(
    chatId,
    `Assalomu alaykum, <b>${firstName}</b>! 👋\n\n` +
    `<b>Debter</b> — qarz va to'lovlarni boshqarish tizimi.\n\n` +
    `Ro'yxatdan o'tish uchun telefon raqamingizni ulashing 👇`,
    {
      reply_markup: {
        keyboard: [[{ text: '📱 Telefon raqamni ulashish', request_contact: true }]],
        resize_keyboard: true,
        one_time_keyboard: true,
      },
    }
  );
}

/**
 * Handle contact sharing — complete registration with phone number
 */
async function handleContactMessage(message: TelegramMessage): Promise<void> {
  const chatId = message.chat.id.toString();
  const telegramId = message.from.id.toString();
  const contact = message.contact!;
  const firstName = contact.first_name || message.from.first_name;
  const lastName = contact.last_name || message.from.last_name;
  const fullName = [firstName, lastName].filter(Boolean).join(' ');
  let phone = contact.phone_number;

  // Normalize phone
  if (!phone.startsWith('+')) phone = '+' + phone;

  // Check if already registered
  const existing = await query(
    'SELECT id FROM profiles WHERE telegram_id = $1',
    [telegramId]
  );

  if (existing.rows.length > 0) {
    // Update phone if missing
    await query(
      'UPDATE profiles SET phone = COALESCE(NULLIF(phone, \'\'), $1) WHERE id = $2',
      [phone, existing.rows[0].id]
    );

    const webAppUrl = env.TELEGRAM_WEBAPP_URL || 'https://debter-tma.vercel.app/';
    await sendTelegramMessage(
      chatId,
      `✅ Raqamingiz saqlandi: <b>${phone}</b>\n\n` +
      `Siz allaqachon ro'yxatdan o'tgansiz. Debter ilovasini oching:`,
      {
        reply_markup: {
          inline_keyboard: [
            [{ text: '📱 Debter ilovasini ochish', web_app: { url: webAppUrl } }],
          ],
        },
      }
    );
    return;
  }

  // Register new user with phone
  const email = `tg_${telegramId}@debter.app`;
  const randomPassword = crypto.randomBytes(32).toString('hex');
  const hashedPassword = await hashPassword(randomPassword);

  const result = await query(
    `INSERT INTO profiles (email, password_hash, full_name, phone, telegram_id, role, language, encryption_enabled)
     VALUES ($1, $2, $3, $4, $5, 'shop_owner', 'uz', false)
     ON CONFLICT (email) DO UPDATE SET telegram_id = $5, phone = $4
     RETURNING id, full_name, role`,
    [email, hashedPassword, fullName, phone, telegramId]
  );

  if (result.rows.length > 0) {
    const webAppUrl = env.TELEGRAM_WEBAPP_URL || 'https://debter-tma.vercel.app/';

    // Remove keyboard
    await sendTelegramMessage(
      chatId,
      `🎉 <b>Ro'yxatdan o'tdingiz, ${fullName}!</b>\n\n` +
      `📱 Raqam: <b>${phone}</b>\n\n` +
      `<b>Nima qila olasiz:</b>\n` +
      `• 👥 Mijozlar qo'shish va qarz yozish\n` +
      `• 🎤 Ovozli buyruqlar ("Alidan 50 ming qarz")\n` +
      `• 📷 Chek va daftar skanerlash\n` +
      `• 🔔 Telegram orqali eslatma yuborish\n` +
      `• 🤖 AI yordamchi\n\n` +
      `Pastdagi tugmani bosib boshlang 👇`,
      {
        reply_markup: {
          inline_keyboard: [
            [{ text: '📱 Debter ilovasini ochish', web_app: { url: webAppUrl } }],
          ],
        },
      }
    );
  } else {
    await sendTelegramMessage(
      chatId,
      `⚠️ Ro'yxatdan o'tishda xatolik yuz berdi. /start buyrug'ini qayta yuboring.`
    );
  }
}

/**
 * Handle debtor portal deep link from QR code
 * When customer scans shop QR → t.me/bot?start=shop_<owner_id>
 */
async function handleDebtorPortalLink(message: TelegramMessage, ownerId: string): Promise<void> {
  const chatId = message.chat.id.toString();
  const telegramId = message.from.id.toString();
  const firstName = message.from.first_name;
  const lastName = message.from.last_name;
  const fullName = [firstName, lastName].filter(Boolean).join(' ');

  // Verify shop owner exists
  const shopOwner = await query(
    'SELECT id, full_name, business_name FROM profiles WHERE id = $1',
    [ownerId]
  );

  if (shopOwner.rows.length === 0) {
    await sendTelegramMessage(chatId, 'Bu QR kod noto\'g\'ri yoki muddati o\'tgan.');
    return;
  }

  const shop = shopOwner.rows[0];

  // Link this telegram user as a debtor for this shop
  await query(
    `INSERT INTO debtor_telegram_links (telegram_id, telegram_name, owner_id, chat_id)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (telegram_id, owner_id) DO UPDATE SET chat_id = $4, telegram_name = $2`,
    [telegramId, fullName, ownerId, chatId]
  );

  // Try to find matching customer by name
  const matchedCustomer = await query(
    `SELECT id, name FROM customers
     WHERE owner_id = $1 AND deleted_at IS NULL
     AND (LOWER(name) LIKE $2 OR LOWER(name) LIKE $3)
     LIMIT 1`,
    [ownerId, `%${firstName.toLowerCase()}%`, `%${fullName.toLowerCase()}%`]
  );

  if (matchedCustomer.rows.length > 0) {
    // Auto-link customer
    await query(
      `UPDATE debtor_telegram_links SET customer_id = $1
       WHERE telegram_id = $2 AND owner_id = $3`,
      [matchedCustomer.rows[0].id, telegramId, ownerId]
    );

    // Show their debts
    const debts = await getCustomerDebts(ownerId, matchedCustomer.rows[0].id);

    await sendTelegramMessage(
      chatId,
      `✅ <b>${shop.business_name || shop.full_name}</b> do'koniga bog'landingiz!\n\n` +
      `Sizning ismingiz: <b>${matchedCustomer.rows[0].name}</b>\n\n` +
      debts,
      { reply_markup: debtorKeyboard() }
    );
  } else {
    await sendTelegramMessage(
      chatId,
      `✅ <b>${shop.business_name || shop.full_name}</b> do'koniga bog'landingiz!\n\n` +
      `Ismingiz: <b>${fullName}</b>\n` +
      `Hozircha sizning nomingizda qarz topilmadi.\n\n` +
      `Do'kon egasi sizni tizimga qo'shgandan keyin, qarzlaringizni shu yerda ko'rishingiz mumkin.`,
      { reply_markup: debtorKeyboard() }
    );
  }
}

/**
 * Handle personal portal deep link from a copied "qarz link"
 * Deep link format: t.me/bot?start=debtor_<access_token>
 * The token already identifies the exact customer, so we bind this Telegram
 * account to that customer and show their debts right away.
 */
async function handleDebtorTokenLink(message: TelegramMessage, token: string): Promise<void> {
  const chatId = message.chat.id.toString();
  const telegramId = message.from.id.toString();
  const firstName = message.from.first_name;
  const lastName = message.from.last_name;
  const fullName = [firstName, lastName].filter(Boolean).join(' ');

  const access = await query(
    `SELECT dat.customer_id, dat.owner_id,
            c.name as customer_name,
            p.full_name as owner_name, p.business_name
     FROM debtor_access_tokens dat
     JOIN customers c ON c.id = dat.customer_id
     JOIN profiles p ON p.id = dat.owner_id
     WHERE dat.token = $1 AND dat.is_active = true
       AND (dat.expires_at IS NULL OR dat.expires_at > NOW())`,
    [token]
  );

  if (access.rows.length === 0) {
    await sendTelegramMessage(chatId, '❌ Bu havola noto\'g\'ri yoki muddati o\'tgan. Do\'kon egasidan yangi qarz linkini so\'rang.');
    return;
  }

  const portal = access.rows[0];
  const shopName = portal.business_name || portal.owner_name || "Do'kon";

  await query(
    `INSERT INTO debtor_telegram_links (telegram_id, telegram_name, owner_id, customer_id, chat_id)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (telegram_id, owner_id)
     DO UPDATE SET customer_id = $4, chat_id = $5, telegram_name = $2`,
    [telegramId, fullName, portal.owner_id, portal.customer_id, chatId]
  );

  await query(
    `UPDATE debtor_access_tokens SET last_accessed_at = NOW() WHERE token = $1`,
    [token]
  );

  const debts = await getCustomerDebts(portal.owner_id, portal.customer_id);

  await sendTelegramMessage(
    chatId,
    `✅ <b>${shopName}</b> do'koniga bog'landingiz!\n\n` +
    `Sizning ismingiz: <b>${portal.customer_name}</b>\n\n` +
    debts,
    { reply_markup: debtorKeyboard() }
  );
}

/**
 * Inline keyboard shown to linked debtors (multi-shop aware)
 */
function debtorKeyboard() {
  return {
    inline_keyboard: [
      [{ text: '📋 Mening Qarzlarim', callback_data: 'debtor_my_debts' }],
      [{ text: '💳 To\'lov qilish', callback_data: 'debtor_pay' }],
    ],
  };
}

/**
 * Get formatted debt text for a customer
 */
async function getCustomerDebts(ownerId: string, customerId: string): Promise<string> {
  const result = await query(
    `SELECT
      COALESCE(SUM(CASE WHEN type = 'debt' THEN amount ELSE 0 END), 0) as total_debt,
      COALESCE(SUM(CASE WHEN type = 'payment' THEN amount ELSE 0 END), 0) as total_paid
     FROM transactions
     WHERE owner_id = $1 AND customer_id = $2`,
    [ownerId, customerId]
  );

  const { total_debt, total_paid } = result.rows[0];
  const outstanding = parseFloat(total_debt) - parseFloat(total_paid);

  if (outstanding <= 0) {
    return '🎉 Sizda qarz yo\'q! Barcha to\'lovlar amalga oshirilgan.';
  }

  const recentTx = await query(
    `SELECT amount, type, description, created_at
     FROM transactions
     WHERE owner_id = $1 AND customer_id = $2
     ORDER BY created_at DESC LIMIT 5`,
    [ownerId, customerId]
  );

  let text = `💰 <b>Qarz holati:</b>\n`;
  text += `Jami qarz: ${formatAmount(parseFloat(total_debt))}\n`;
  text += `To'langan: ${formatAmount(parseFloat(total_paid))}\n`;
  text += `<b>Qoldiq: ${formatAmount(outstanding)}</b>\n`;

  if (recentTx.rows.length > 0) {
    text += `\n📋 <b>So'nggi amallar:</b>\n`;
    for (const tx of recentTx.rows) {
      const icon = tx.type === 'debt' ? '🔴' : '🟢';
      const label = tx.type === 'debt' ? 'qarz' : 'to\'lov';
      text += `${icon} ${formatAmount(parseFloat(tx.amount))} (${label})`;
      if (tx.description) text += ` — ${tx.description}`;
      text += '\n';
    }
  }

  return text;
}

/**
 * Aggregate a linked debtor's debts across ALL shops they are linked to.
 * Returns the formatted text plus whether the user has any shop link.
 */
async function getLinkedDebtsText(telegramId: string): Promise<{ text: string; hasLinks: boolean }> {
  // Find all shops this telegram user is linked to as debtor
  const links = await query(
    `SELECT dtl.owner_id, dtl.customer_id, p.full_name as shop_name, p.business_name
     FROM debtor_telegram_links dtl
     JOIN profiles p ON p.id = dtl.owner_id
     WHERE dtl.telegram_id = $1 AND dtl.customer_id IS NOT NULL`,
    [telegramId]
  );

  if (links.rows.length === 0) {
    // Check if linked but not matched to customer
    const unlinked = await query(
      'SELECT owner_id FROM debtor_telegram_links WHERE telegram_id = $1',
      [telegramId]
    );

    if (unlinked.rows.length > 0) {
      return {
        text: '⏳ Siz do\'konga bog\'langansiz, lekin hali tizimda ismingiz topilmagan.\n\n' +
          'Do\'kon egasi sizni mijoz sifatida qo\'shgandan keyin qarzlaringizni ko\'rishingiz mumkin.',
        hasLinks: false,
      };
    }
    return {
      text: '❌ Hech qanday do\'konga bog\'lanmagansiz.\n\n' +
        'Do\'kon egasining QR kodini skanerlang yoki qarz havolasini bosing — avtomatik bog\'lanasiz.',
      hasLinks: false,
    };
  }

  let text = '📊 <b>Sizning qarzlaringiz:</b>\n\n';

  for (const link of links.rows) {
    const shopName = link.business_name || link.shop_name;
    text += `🏪 <b>${shopName}</b>\n`;
    text += await getCustomerDebts(link.owner_id, link.customer_id);
    text += '\n\n';
  }

  return { text, hasLinks: true };
}

/**
 * /mening_qarzim command — customer sees their own debts across all linked shops
 */
async function handleMyDebtCommand(message: TelegramMessage): Promise<void> {
  const chatId = message.chat.id.toString();
  const telegramId = message.from.id.toString();

  const { text } = await getLinkedDebtsText(telegramId);

  await sendTelegramMessage(chatId, text, { reply_markup: debtorKeyboard() });
}

/**
 * Inline button: "Mening Qarzlarim" — resend aggregated debts across all shops
 */
async function handleDebtorMyDebts(chatId: string, callbackQuery: TelegramCallbackQuery): Promise<void> {
  const telegramId = callbackQuery.from.id.toString();
  const { text } = await getLinkedDebtsText(telegramId);
  await answerCallbackQuery(callbackQuery.id);
  await sendTelegramMessage(chatId, text, { reply_markup: debtorKeyboard() });
}

/**
 * Inline button: "To'lov qilish" — payment instructions
 */
async function handleDebtorPay(chatId: string, callbackQuery: TelegramCallbackQuery): Promise<void> {
  await answerCallbackQuery(callbackQuery.id, 'To\'lov yo\'riqnomasi');
  await sendTelegramMessage(
    chatId,
    `💳 <b>To'lov qilish yo'riqnomasi</b>\n\n` +
    `Qarzingizni quyidagi usullardan birida to'lang:\n\n` +
    `1️⃣ Do'konga naqd pul yoki bank kartasi orqali to'lang\n` +
    `2️⃣ To'lovdan so'ng do'kon egasi Debter tizimida tasdiqlaydi\n` +
    `3️⃣ Holatni kuzatish uchun /mening_qarzim buyrug'ini yuboring\n\n` +
    `Savollar bo'lsa, do'kon egasi bilan bevosita bog'laning.`
  );
}

/**
 * /qarz command — show total debt summary
 */
async function handleDebtCommand(message: TelegramMessage): Promise<void> {
  const chatId = message.chat.id.toString();
  const telegramId = message.from.id.toString();

  const user = await findUserByTelegramId(telegramId);
  if (!user) {
    await sendTelegramMessage(chatId, 'Hisobingiz topilmadi. /start buyrug\'ini yuboring.');
    return;
  }

  const stats = await query(
    `SELECT
      COALESCE(SUM(CASE WHEN type = 'debt' THEN amount ELSE 0 END), 0) as total_debt,
      COALESCE(SUM(CASE WHEN type = 'payment' THEN amount ELSE 0 END), 0) as total_paid,
      COUNT(DISTINCT customer_id) as customer_count
     FROM transactions WHERE owner_id = $1`,
    [user.id]
  );

  const { total_debt, total_paid, customer_count } = stats.rows[0];
  const outstanding = parseFloat(total_debt) - parseFloat(total_paid);

  const pendingReminders = await query(
    "SELECT COUNT(*) FROM reminders WHERE owner_id = $1 AND status = 'pending'",
    [user.id]
  );

  await sendTelegramMessage(
    chatId,
    `📊 <b>Qarz holati</b>\n\n` +
    `💰 Jami qarz: <b>${formatAmount(parseFloat(total_debt))}</b>\n` +
    `✅ To'langan: <b>${formatAmount(parseFloat(total_paid))}</b>\n` +
    `📍 Qoldiq: <b>${formatAmount(outstanding)}</b>\n\n` +
    `👥 Mijozlar: ${customer_count}\n` +
    `🔔 Kutilayotgan eslatmalar: ${pendingReminders.rows[0].count}`
  );
}

/**
 * /mijozlar command — list top 5 debtors
 */
async function handleCustomersCommand(message: TelegramMessage): Promise<void> {
  const chatId = message.chat.id.toString();
  const telegramId = message.from.id.toString();

  const user = await findUserByTelegramId(telegramId);
  if (!user) {
    await sendTelegramMessage(chatId, 'Hisobingiz topilmadi. /start buyrug\'ini yuboring.');
    return;
  }

  const topDebtors = await query(
    `SELECT c.name,
      SUM(CASE WHEN t.type = 'debt' THEN t.amount ELSE 0 END) -
      SUM(CASE WHEN t.type = 'payment' THEN t.amount ELSE 0 END) as balance
     FROM transactions t
     JOIN customers c ON c.id = t.customer_id
     WHERE t.owner_id = $1 AND c.deleted_at IS NULL
     GROUP BY c.id, c.name
     HAVING SUM(CASE WHEN t.type = 'debt' THEN t.amount ELSE 0 END) -
            SUM(CASE WHEN t.type = 'payment' THEN t.amount ELSE 0 END) > 0
     ORDER BY balance DESC LIMIT 5`,
    [user.id]
  );

  if (topDebtors.rows.length === 0) {
    await sendTelegramMessage(chatId, 'Hozircha qarzdor mijozlar yo\'q. 🎉');
    return;
  }

  let text = '👥 <b>Eng ko\'p qarzdorlar (Top 5)</b>\n\n';
  topDebtors.rows.forEach((row: any, index: number) => {
    text += `${index + 1}. <b>${row.name}</b> — ${formatAmount(parseFloat(row.balance))}\n`;
  });

  await sendTelegramMessage(chatId, text);
}

/**
 * /yordam command — help text
 */
async function handleHelpCommand(message: TelegramMessage): Promise<void> {
  const chatId = message.chat.id.toString();

  await sendTelegramMessage(
    chatId,
    `🤖 <b>Debter AI Bot - Yordam</b>\n\n` +
    `<b>Buyruqlar:</b>\n` +
    `/start — Botni boshlash va hisobni bog'lash\n` +
    `/register — Ro'yxatdan o'tish (do'kon egasi sifatida)\n` +
    `/qarz — Umumiy qarz holati\n` +
    `/mijozlar — Eng ko'p qarzdorlar (Top 5)\n` +
    `/mening_qarzim — Sizning qarzlaringiz (mijoz sifatida)\n` +
    `/hisobim — Hisob ma'lumotlari\n` +
    `/yordam — Ushbu yordam xabari\n\n` +
    `<b>AI yordamchi:</b>\n` +
    `Menga oddiy matnda savol yozing:\n` +
    `• "Alining qarzi qancha?"\n` +
    `• "Bugun kimlar to'ladi?"\n` +
    `• "Eng katta qarzdor kim?"\n\n` +
    `<b>Ovozli xabar:</b>\n` +
    `Ovozli xabar yuboring — men uni tanib, qayta ishlayman.\n\n` +
    `📱 To'liq imkoniyatlar: debter.app`
  );
}

/**
 * /register command — register as shop owner directly from bot
 */
async function handleRegisterCommand(message: TelegramMessage): Promise<void> {
  const chatId = message.chat.id.toString();
  const telegramId = message.from.id.toString();
  const firstName = message.from.first_name;
  const lastName = message.from.last_name;
  const fullName = [firstName, lastName].filter(Boolean).join(' ');

  // Check if already registered
  const existing = await query(
    'SELECT id FROM profiles WHERE telegram_id = $1',
    [telegramId]
  );

  if (existing.rows.length > 0) {
    await sendTelegramMessage(
      chatId,
      '✅ Siz allaqachon ro\'yxatdan o\'tgansiz!\n\n' +
      '/qarz — Qarz holatini ko\'rish\n' +
      '/hisobim — Hisob ma\'lumotlari'
    );
    return;
  }

  // Register new user via Telegram
  const email = `tg_${telegramId}@debter.app`;
  const randomPassword = crypto.randomBytes(32).toString('hex');
  const hashedPassword = await hashPassword(randomPassword);

  const result = await query(
    `INSERT INTO profiles (email, password_hash, full_name, telegram_id, role, language, encryption_enabled)
     VALUES ($1, $2, $3, $4, 'shop_owner', 'uz', false)
     ON CONFLICT (email) DO NOTHING
     RETURNING id, email, full_name, role`,
    [email, hashedPassword, fullName, telegramId]
  );

  if (result.rows.length === 0) {
    await sendTelegramMessage(
      chatId,
      '⚠️ Ro\'yxatdan o\'tishda xatolik. Iltimos, /start buyrug\'ini yuboring.'
    );
    return;
  }

  await sendTelegramMessage(
    chatId,
    `🎉 <b>Tabriklaymiz, ${fullName}!</b>\n\n` +
    `Siz Debter tizimida muvaffaqiyatli ro'yxatdan o'tdingiz.\n\n` +
    `<b>Sizning imkoniyatlaringiz:</b>\n` +
    `• Mijozlar (qarzdorlar) qo'shish\n` +
    `• Qarzlarni yozib borish\n` +
    `• SMS va Telegram orqali eslatmalar\n` +
    `• AI yordamchi\n\n` +
    `<b>Keyingi qadamlar:</b>\n` +
    `1. Debter ilovasiga kiring: debter.app\n` +
    `2. Yoki shu bot orqali savol bering\n\n` +
    `Buyruqlar: /qarz, /mijozlar, /yordam`
  );
}

/**
 * /hisobim command — show account info
 */
async function handleMyAccountCommand(message: TelegramMessage): Promise<void> {
  const chatId = message.chat.id.toString();
  const telegramId = message.from.id.toString();

  const user = await query(
    `SELECT id, email, full_name, phone, role, business_name, language, created_at
     FROM profiles WHERE telegram_id = $1`,
    [telegramId]
  );

  if (user.rows.length === 0) {
    await sendTelegramMessage(
      chatId,
      '❌ Hisob topilmadi.\n\n/register — Ro\'yxatdan o\'tish\n/start — Boshlash'
    );
    return;
  }

  const profile = user.rows[0];
  const botUsername = env.TELEGRAM_BOT_USERNAME || 'debteraibot';
  const qrLink = `https://t.me/${botUsername}?start=shop_${profile.id}`;

  const stats = await query(
    `SELECT
      COUNT(DISTINCT c.id) as customers_count,
      COALESCE(SUM(CASE WHEN t.type = 'debt' THEN t.amount ELSE 0 END), 0) as total_debt,
      COALESCE(SUM(CASE WHEN t.type = 'payment' THEN t.amount ELSE 0 END), 0) as total_paid
     FROM customers c
     LEFT JOIN transactions t ON t.customer_id = c.id AND t.owner_id = $1
     WHERE c.owner_id = $1 AND c.deleted_at IS NULL`,
    [profile.id]
  );

  const s = stats.rows[0];
  const outstanding = parseFloat(s.total_debt) - parseFloat(s.total_paid);

  await sendTelegramMessage(
    chatId,
    `👤 <b>Hisob ma'lumotlari</b>\n\n` +
    `<b>Ism:</b> ${profile.full_name}\n` +
    `<b>Telefon:</b> ${profile.phone || 'kiritilmagan'}\n` +
    `<b>Biznes:</b> ${profile.business_name || 'kiritilmagan'}\n` +
    `<b>Rol:</b> ${profile.role}\n` +
    `<b>Til:</b> ${profile.language || 'uz'}\n\n` +
    `📊 <b>Statistika:</b>\n` +
    `👥 Mijozlar: ${s.customers_count}\n` +
    `💰 Jami qarz: ${formatAmount(parseFloat(s.total_debt))}\n` +
    `✅ To'langan: ${formatAmount(parseFloat(s.total_paid))}\n` +
    `📍 Qoldiq: ${formatAmount(outstanding)}\n\n` +
    `🔗 <b>QR link (mijozlar uchun):</b>\n` +
    `<code>${qrLink}</code>\n\n` +
    `Bu linkni QR kodga aylantiring — mijozlaringiz skanerlaydi va bot orqali qarzlarini ko'radi.`
  );
}

/**
 * Handle regular text messages — AI chat
 */
async function handleTextMessage(message: TelegramMessage): Promise<void> {
  const chatId = message.chat.id.toString();
  const telegramId = message.from.id.toString();
  const text = message.text!;

  const user = await findUserByTelegramId(telegramId);
  if (!user) {
    await sendTelegramMessage(chatId, 'Hisobingiz topilmadi. /start buyrug\'ini yuboring.');
    return;
  }

  try {
    // Report/stats requests → deterministic DB summary. Never hand financial
    // arithmetic to the LLM (it hallucinates totals — once claimed "0 qarz").
    if (detectReportIntent(text)) {
      const summary = await dashboardService.getFinancialSummary(user.id);
      await sendTelegramMessage(chatId, formatFinancialSummary(summary));
      return;
    }

    // Get user context
    const stats = await dashboardService.getFinancialSummary(user.id);

    const recentTx = await query(
      `SELECT t.amount, t.type, t.description, t.created_at, c.name as customer_name
       FROM transactions t
       JOIN customers c ON c.id = t.customer_id
       WHERE t.owner_id = $1
       ORDER BY t.created_at DESC LIMIT 10`,
      [user.id]
    );

    const context = `Foydalanuvchi statistikasi:
- Jami qarz: ${stats.total_debt} UZS
- Jami to'langan: ${stats.total_paid} UZS
- Qoldiq qarz: ${stats.outstanding} UZS
- Mijozlar soni: ${stats.customer_count}

So'nggi tranzaksiyalar:
${recentTx.rows.map((t: any) => `- ${t.customer_name}: ${t.type === 'debt' ? 'qarz' : 'to\'lov'} ${t.amount} UZS`).join('\n')}`;

    const systemPrompt = `Sen "Debter AI" — Telegram bot orqali ishlaydigan qarz boshqaruv yordamchisisan.
Foydalanuvchiga o'zbek tilida qisqa va foydali javob ber.
Telegram uchun mos formatda (HTML) javob ber.

${context}

MUHIM: Hech qachon arifmetika hisoblama. Jami summalarni qo'shma, ayirma, o'zgartirma va "hammasi to'landi" kabi xulosalar chiqarma. Statistikadagi raqamlar aniq va to'g'ri — ularni aynan ko'chirib ishlat.`;

    const response = await chatCompletion(
      [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: text },
      ],
      { temperature: 0.7, max_tokens: 512 }
    );

    await sendTelegramMessage(chatId, response);
  } catch (error: any) {
    logger.error(`AI chat error for telegram user ${telegramId}: ${error.message}`);
    await sendTelegramMessage(chatId, 'Kechirasiz, xatolik yuz berdi. Qayta urinib ko\'ring.');
  }
}

/**
 * Handle voice messages — download, transcribe, process
 */
async function handleVoiceMessage(message: TelegramMessage): Promise<void> {
  const chatId = message.chat.id.toString();
  const telegramId = message.from.id.toString();

  const user = await findUserByTelegramId(telegramId);
  if (!user) {
    await sendTelegramMessage(chatId, 'Hisobingiz topilmadi. /start buyrug\'ini yuboring.');
    return;
  }

  try {
    await sendTelegramMessage(chatId, '🎤 Ovozli xabar qayta ishlanmoqda...');

    // Download voice file
    const fileBuffer = await downloadTelegramFile(message.voice!.file_id);

    // Save temporarily
    const tmpDir = path.join(process.cwd(), 'uploads', 'tmp');
    if (!fs.existsSync(tmpDir)) {
      fs.mkdirSync(tmpDir, { recursive: true });
    }
    const tmpPath = path.join(tmpDir, `voice_${Date.now()}_${message.from.id}.ogg`);
    fs.writeFileSync(tmpPath, fileBuffer);

    // Send audio directly to Gemini — transcription + extraction in one call.
    // processVoiceCommand removes the temp file itself.
    let transcription: string;
    let extracted: any;
    try {
      const result = await aiService.processVoiceCommand(user.id, tmpPath);
      transcription = result.transcription;
      extracted = result.extracted;
    } catch (error: any) {
      logger.error(`Voice processing error for telegram user ${telegramId}: ${error.message}`);
      await sendTelegramMessage(chatId, 'Ovozli xabarni qayta ishlashda xatolik. Qayta urinib ko\'ring.');
      return;
    }

    if (!transcription || transcription.trim().length === 0) {
      await sendTelegramMessage(chatId, 'Ovozli xabarni tanib bo\'lmadi. Qayta urinib ko\'ring.');
      return;
    }

    // If a transaction was recognized → show an editable confirm card
    if (extracted.amount && (extracted.customer_name || extracted.matched_customer)) {
      const resolution = extracted.resolution;
      const isResolved = resolution === 'exact' || resolution === 'fuzzy';

      const pending: PendingVoiceAction = {
        ownerTelegramId: telegramId,
        transcription,
        amount: extracted.amount,
        type: extracted.type === 'payment' ? 'payment' : 'debt',
        customerName: extracted.customer_name || undefined,
        matchedCustomerId: isResolved ? extracted.matched_customer?.id : undefined,
        matchedCustomerName: isResolved ? extracted.matched_customer?.name : undefined,
        candidates: extracted.candidates || [],
      };

      pendingVoiceActions.set(chatId, pending);
      await renderVoiceConfirmCard(chatId, pending);
      return;
    }

    // Not a transaction command — treat as a regular message (AI chat)
    const fakeMessage: TelegramMessage = {
      ...message,
      text: transcription,
      voice: undefined,
    };
    await handleTextMessage(fakeMessage);
  } catch (error: any) {
    logger.error(`Voice processing error for telegram user ${telegramId}: ${error.message}`);
    await sendTelegramMessage(chatId, 'Ovozli xabarni qayta ishlashda xatolik. Matn yuboring.');
  }
}

/**
 * Render (or re-render) the voice transaction confirm card with inline keyboard
 */
async function renderVoiceConfirmCard(chatId: string, pending: PendingVoiceAction): Promise<void> {
  const text = buildVoiceConfirmText(pending);
  const keyboard: any[][] = [];

  if (pending.matchedCustomerId && pending.matchedCustomerName) {
    keyboard.push([
      { text: `✅ Tasdiqlash: ${pending.matchedCustomerName}`, callback_data: 'voice_confirm:' },
    ]);
  }

  if (pending.candidates && pending.candidates.length > 0) {
    for (const candidate of pending.candidates) {
      keyboard.push([{ text: `👤 ${candidate.name}`, callback_data: `voice_choose:${candidate.id}` }]);
    }
  }

  if (pending.customerName && !pending.matchedCustomerId) {
    keyboard.push([
      { text: `🆕 Yangi mijoz: ${pending.customerName}`, callback_data: 'voice_confirm_new:' },
    ]);
  }

  keyboard.push([{ text: '❌ Bekor qilish', callback_data: 'voice_cancel:' }]);

  const options = {
    parse_mode: 'HTML' as const,
    reply_markup: { inline_keyboard: keyboard },
  };

  if (pending.messageId) {
    await editTelegramMessage(chatId, pending.messageId, text, options);
  } else {
    const sent = await sendTelegramMessage(chatId, text, options);
    pending.messageId = sent?.message_id;
  }
}

function buildVoiceConfirmText(pending: PendingVoiceAction): string {
  let text = '🎤 <b>Ovozli buyruq tanindi</b>\n\n';
  text += `<i>${escapeHtml(pending.transcription)}</i>\n\n`;
  if (pending.matchedCustomerName) {
    text += `👤 Mijoz: <b>${escapeHtml(pending.matchedCustomerName)}</b>\n`;
  } else if (pending.customerName) {
    text += `👤 Mijoz: <b>${escapeHtml(pending.customerName)}</b>\n`;
  }
  if (pending.amount) {
    text += `💰 Summa: <b>${formatAmount(pending.amount)}</b>\n`;
  }
  if (pending.type) {
    text += `📊 Tur: <b>${pending.type === 'payment' ? "To'lov" : 'Qarz'}</b>\n`;
  }
  text += '\nQuyidagilardan birini tanlang:';
  return text;
}

function escapeHtml(str: string): string {
  return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/**
 * Confirm and save a voice transaction to an existing (matched) customer
 */
async function handleVoiceConfirm(chatId: string, callbackQuery: TelegramCallbackQuery): Promise<void> {
  const pending = pendingVoiceActions.get(chatId);
  const telegramId = callbackQuery.from.id.toString();

  if (!pending || pending.ownerTelegramId !== telegramId) {
    await answerCallbackQuery(callbackQuery.id, 'Amal muddati o\'tgan yoki mavjud emas');
    return;
  }

  if (!pending.amount || !pending.matchedCustomerId) {
    await answerCallbackQuery(callbackQuery.id, 'Ma\'lumot yetarli emas');
    return;
  }

  const owner = await findUserByTelegramId(telegramId);
  if (!owner) {
    await answerCallbackQuery(callbackQuery.id, 'Hisob topilmadi');
    return;
  }

  try {
    await aiService.confirmVoiceEntry(owner.id, {
      transcription: pending.transcription,
      customer_id: pending.matchedCustomerId,
      amount: pending.amount,
      type: pending.type || 'debt',
    });
    pendingVoiceActions.delete(chatId);
    await answerCallbackQuery(callbackQuery.id, '✅ Saqlandi');
    await editTelegramMessage(chatId, pending.messageId!, `✅ <b>Saqlandi!</b>\n\n${buildVoiceConfirmText(pending)}`);
  } catch (error: any) {
    logger.error(`Voice confirm error for chat ${chatId}: ${error.message}`);
    await answerCallbackQuery(callbackQuery.id, 'Saqlashda xatolik');
  }
}

/**
 * Confirm and save a voice transaction creating a new customer
 */
async function handleVoiceConfirmNew(chatId: string, callbackQuery: TelegramCallbackQuery): Promise<void> {
  const pending = pendingVoiceActions.get(chatId);
  const telegramId = callbackQuery.from.id.toString();

  if (!pending || pending.ownerTelegramId !== telegramId) {
    await answerCallbackQuery(callbackQuery.id, 'Amal muddati o\'tgan yoki mavjud emas');
    return;
  }

  if (!pending.amount || !pending.customerName) {
    await answerCallbackQuery(callbackQuery.id, 'Ma\'lumot yetarli emas');
    return;
  }

  const owner = await findUserByTelegramId(telegramId);
  if (!owner) {
    await answerCallbackQuery(callbackQuery.id, 'Hisob topilmadi');
    return;
  }

  try {
    await aiService.confirmVoiceEntry(owner.id, {
      transcription: pending.transcription,
      new_customer_name: pending.customerName,
      amount: pending.amount,
      type: pending.type || 'debt',
    });
    pendingVoiceActions.delete(chatId);
    await answerCallbackQuery(callbackQuery.id, '✅ Saqlandi');
    await editTelegramMessage(chatId, pending.messageId!, `✅ <b>Saqlandi!</b>\n\n${buildVoiceConfirmText(pending)}`);
  } catch (error: any) {
    logger.error(`Voice confirm-new error for chat ${chatId}: ${error.message}`);
    await answerCallbackQuery(callbackQuery.id, 'Saqlashda xatolik');
  }
}

/**
 * Pick one of the candidate customers (resolution = multiple)
 */
async function handleVoiceChoose(
  customerId: string,
  chatId: string,
  callbackQuery: TelegramCallbackQuery
): Promise<void> {
  const pending = pendingVoiceActions.get(chatId);
  const telegramId = callbackQuery.from.id.toString();

  if (!pending || pending.ownerTelegramId !== telegramId) {
    await answerCallbackQuery(callbackQuery.id, 'Amal muddati o\'tgan yoki mavjud emas');
    return;
  }

  const candidate = pending.candidates?.find((c) => c.id === customerId);
  if (!candidate) {
    await answerCallbackQuery(callbackQuery.id, 'Mijoz topilmadi');
    return;
  }

  pending.matchedCustomerId = candidate.id;
  pending.matchedCustomerName = candidate.name;
  pending.candidates = [];

  await answerCallbackQuery(callbackQuery.id, `Tanlandi: ${candidate.name}`);
  await renderVoiceConfirmCard(chatId, pending);
}

/**
 * Cancel a pending voice transaction
 */
async function handleVoiceCancel(chatId: string, callbackQuery: TelegramCallbackQuery): Promise<void> {
  const pending = pendingVoiceActions.get(chatId);
  const telegramId = callbackQuery.from.id.toString();

  if (!pending || pending.ownerTelegramId !== telegramId) {
    await answerCallbackQuery(callbackQuery.id, 'Amal muddati o\'tgan yoki mavjud emas');
    return;
  }

  pendingVoiceActions.delete(chatId);
  await answerCallbackQuery(callbackQuery.id, 'Bekor qilindi');
  if (pending.messageId) {
    await editTelegramMessage(chatId, pending.messageId, '❌ Bekor qilindi.');
  }
}

/**
 * Handle callback queries from inline buttons
 */
async function handleCallbackQuery(callbackQuery: TelegramCallbackQuery): Promise<void> {
  const data = callbackQuery.data;
  const chatId = callbackQuery.message?.chat.id.toString();

  if (!data || !chatId) {
    await answerCallbackQuery(callbackQuery.id);
    return;
  }

  try {
    if (data.startsWith('reminder_paid:')) {
      const reminderId = data.replace('reminder_paid:', '');
      await handleReminderPaid(reminderId, chatId, callbackQuery);
    } else if (data.startsWith('reminder_later:')) {
      const reminderId = data.replace('reminder_later:', '');
      await handleReminderLater(reminderId, chatId, callbackQuery);
    } else if (data === 'voice_confirm:') {
      await handleVoiceConfirm(chatId, callbackQuery);
    } else if (data === 'voice_confirm_new:') {
      await handleVoiceConfirmNew(chatId, callbackQuery);
    } else if (data === 'voice_cancel:') {
      await handleVoiceCancel(chatId, callbackQuery);
    } else if (data.startsWith('voice_choose:')) {
      await handleVoiceChoose(data.replace('voice_choose:', ''), chatId, callbackQuery);
    } else if (data === 'debtor_my_debts') {
      await handleDebtorMyDebts(chatId, callbackQuery);
    } else if (data === 'debtor_pay') {
      await handleDebtorPay(chatId, callbackQuery);
    }
  } catch (error: any) {
    logger.error(`Callback query error: ${error.message}`);
    await answerCallbackQuery(callbackQuery.id, 'Xatolik yuz berdi');
  }
}

/**
 * Handle "Paid" button press on reminder
 */
async function handleReminderPaid(
  reminderId: string,
  chatId: string,
  callbackQuery: TelegramCallbackQuery
): Promise<void> {
  // Get reminder details
  const reminder = await query(
    `SELECT r.*, t.amount, t.owner_id, c.name as customer_name
     FROM reminders r
     LEFT JOIN transactions t ON t.id = r.debt_id
     LEFT JOIN customers c ON c.id = r.customer_id
     WHERE r.id = $1`,
    [reminderId]
  );

  if (reminder.rows.length === 0) {
    await answerCallbackQuery(callbackQuery.id, 'Eslatma topilmadi');
    return;
  }

  // Mark reminder as handled
  await query(
    "UPDATE reminders SET status = 'sent', sent_at = NOW() WHERE id = $1",
    [reminderId]
  );

  await answerCallbackQuery(callbackQuery.id, 'To\'lov qayd etildi ✅');
  await sendTelegramMessage(
    chatId,
    `✅ <b>${reminder.rows[0].customer_name}</b> uchun to'lov qayd etildi.\n` +
    `Debter ilovasida tranzaksiyani tasdiqlang.`
  );

  // Retention: shop owner'ga push — qarzdor to'lovni tasdiqladi
  notificationsService
    .sendPushNotification(
      reminder.rows[0].owner_id,
      'Qarzdor to\'lovni tasdiqladi',
      `${reminder.rows[0].customer_name} eslatmaga "To'landi" deb javob berdi. Tasdiqlang.`,
      { type: 'payment_confirmation' }
    )
    .catch((err: any) => {
      logger.warn(`Failed to push reminder-paid notification: ${err.message}`);
    });
}

/**
 * Handle "Later" button press on reminder
 */
async function handleReminderLater(
  reminderId: string,
  chatId: string,
  callbackQuery: TelegramCallbackQuery
): Promise<void> {
  // Reschedule reminder for 24 hours later
  await query(
    `UPDATE reminders SET scheduled_time = NOW() + INTERVAL '24 hours'
     WHERE id = $1 AND status = 'pending'`,
    [reminderId]
  );

  await answerCallbackQuery(callbackQuery.id, '24 soatdan keyin eslatiladi ⏰');
  await sendTelegramMessage(
    chatId,
    '⏰ Eslatma 24 soatdan keyin qayta yuboriladi.'
  );
}

/**
 * Find user by Telegram ID
 */
async function findUserByTelegramId(telegramId: string): Promise<{ id: string } | null> {
  const result = await query(
    'SELECT id FROM profiles WHERE telegram_id = $1',
    [telegramId]
  );

  return result.rows.length > 0 ? result.rows[0] : null;
}

/**
 * Format amount for display
 */
function formatAmount(amount: number): string {
  return new Intl.NumberFormat('uz-UZ').format(amount) + ' UZS';
}
