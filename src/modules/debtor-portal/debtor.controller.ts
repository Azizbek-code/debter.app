import { Request, Response } from 'express';
import * as debtorService from './debtor.service';
import { query } from '../../config/database';
import { env } from '../../config/env';
import { sendSMS } from '../../utils/sms';
import { sendWhatsAppTemplate } from '../../utils/whatsapp';
import { sendTelegramMessage } from '../telegram-bot/bot.service';
import { success, error, notFound } from '../../utils/apiResponse';
import { logger } from '../../utils/logger';
import { isEncrypted, decrypt } from '../../utils/encryption';
import { escapeHtml } from '../../utils/html';

// === Owner-side endpoints (manage debtor access) ===

export async function generateToken(req: Request, res: Response) {
  try {
    const customerId = req.params.customerId as string;
    const { phone } = req.body;
    const token = await debtorService.generateAccessToken(req.user!.userId, customerId, phone);
    const botUsername = env.TELEGRAM_BOT_USERNAME || 'debteraibot';
    success(res, {
      message: 'Qarzdor uchun kirish tokeni yaratildi',
      data: {
        token: token.token,
        link: `https://t.me/${botUsername}?start=debtor_${token.token}`,
        expires_at: token.expires_at,
      },
    });
  } catch (err: any) {
    error(res, err.message, 500);
  }
}

export async function createInvite(req: Request, res: Response) {
  try {
    const { customer_id } = req.body;
    // 7 kunlik, bir martalik "taklif" tokeni
    const token = await debtorService.generateAccessToken(req.user!.userId, customer_id, undefined, 7);
    const botUsername = env.TELEGRAM_BOT_USERNAME || 'debteraibot';
    success(res, {
      message: 'Taklif havolasi yaratildi (7 kun amal qiladi)',
      data: {
        token: token.token,
        link: `https://t.me/${botUsername}?start=debtor_${token.token}`,
        expires_at: token.expires_at,
      },
    });
  } catch (err: any) {
    error(res, err.message, 500);
  }
}

export async function getReceiptHtml(req: Request, res: Response) {
  try {
    const customerId = req.params.customerId as string;
    const html = await debtorService.renderReceiptHtml(req.user!.userId, customerId);
    if (!html) return notFound(res, 'Mijoz topilmadi yoki sizga tegishli emas');
    res.set('Content-Type', 'text/html; charset=utf-8');
    res.send(html);
  } catch (err: any) {
    error(res, err.message, 500);
  }
}

export async function getTokens(req: Request, res: Response) {
  try {
    const customerId = req.params.customerId as string;
    const tokens = await debtorService.getCustomerTokens(req.user!.userId, customerId);
    success(res, { data: tokens });
  } catch (err: any) {
    error(res, err.message, 500);
  }
}

export async function revokeToken(req: Request, res: Response) {
  try {
    const tokenId = req.params.tokenId as string;
    const result = await debtorService.revokeToken(req.user!.userId, tokenId);
    if (!result) return notFound(res, 'Token topilmadi');
    success(res, { message: 'Token bekor qilindi' });
  } catch (err: any) {
    error(res, err.message, 500);
  }
}

export async function getPaymentRequests(req: Request, res: Response) {
  try {
    const status = req.query.status as string | undefined;
    const requests = await debtorService.getPaymentRequests(req.user!.userId, status);
    success(res, { data: requests });
  } catch (err: any) {
    error(res, err.message, 500);
  }
}

export async function reviewPaymentRequest(req: Request, res: Response) {
  try {
    const requestId = req.params.requestId as string;
    const { action } = req.body;
    const result = await debtorService.reviewPaymentRequest(req.user!.userId, requestId, action);
    if (!result) return notFound(res, 'So\'rov topilmadi yoki allaqachon ko\'rib chiqilgan');
    success(res, { message: action === 'approved' ? 'To\'lov tasdiqlandi' : 'So\'rov rad etildi', data: result });
  } catch (err: any) {
    error(res, err.message, 500);
  }
}

export async function getDisputes(req: Request, res: Response) {
  try {
    const status = req.query.status as string | undefined;
    const disputes = await debtorService.getDisputes(req.user!.userId, status);
    success(res, { data: disputes });
  } catch (err: any) {
    error(res, err.message, 500);
  }
}

export async function resolveDispute(req: Request, res: Response) {
  try {
    const disputeId = req.params.disputeId as string;
    const { action, resolution } = req.body;
    const result = await debtorService.resolveDispute(req.user!.userId, disputeId, action, resolution);
    if (!result) return notFound(res, 'Nizo topilmadi yoki allaqachon hal qilingan');
    success(res, { message: 'Nizo hal qilindi', data: result });
  } catch (err: any) {
    error(res, err.message, 500);
  }
}

// === Public debtor-side endpoints (no auth, token-based) ===

export async function debtorLogin(req: Request, res: Response) {
  try {
    const token = req.params.token as string;
    const access = await debtorService.validateToken(token);
    if (!access) {
      return error(res, 'Noto\'g\'ri yoki muddati o\'tgan havola', 401);
    }
    success(res, {
      data: {
        customer_name: access.customer_name,
        owner_name: access.owner_name,
        business_name: access.business_name,
        token,
      },
    });
  } catch (err: any) {
    error(res, err.message, 500);
  }
}

export async function debtorDashboard(req: Request, res: Response) {
  try {
    const token = req.params.token as string;
    const access = await debtorService.validateToken(token);
    if (!access) {
      return error(res, 'Noto\'g\'ri yoki muddati o\'tgan havola', 401);
    }

    const summary = await debtorService.getDebtorSummary(access.customer_id, access.owner_id);
    success(res, { data: summary });
  } catch (err: any) {
    error(res, err.message, 500);
  }
}

export async function debtorSubmitPayment(req: Request, res: Response) {
  try {
    const token = req.params.token as string;
    const access = await debtorService.validateToken(token);
    if (!access) {
      return error(res, 'Noto\'g\'ri yoki muddati o\'tgan havola', 401);
    }

    const { amount, proof_url, note } = req.body;
    const request = await debtorService.submitPaymentRequest(
      access.customer_id, access.owner_id, amount, proof_url, note
    );
    success(res, { message: 'To\'lov so\'rovi yuborildi. Do\'kon egasi tasdiqlashini kuting.', data: request });
  } catch (err: any) {
    error(res, err.message, 500);
  }
}

export async function debtorSubmitDispute(req: Request, res: Response) {
  try {
    const token = req.params.token as string;
    const access = await debtorService.validateToken(token);
    if (!access) {
      return error(res, 'Noto\'g\'ri yoki muddati o\'tgan havola', 401);
    }

    const { transaction_id, reason } = req.body;
    const dispute = await debtorService.submitDispute(
      access.customer_id, access.owner_id, transaction_id || null, reason
    );
    success(res, { message: 'Nizo yuborildi', data: dispute });
  } catch (err: any) {
    error(res, err.message, 500);
  }
}

// === Send portal link via SMS/Telegram ===

export async function sendPortalLink(req: Request, res: Response) {
  try {
    const customerId = req.params.customerId as string;
    const ownerId = req.user!.userId;
    const { channel } = req.body;

    const token = await debtorService.generateAccessToken(ownerId, customerId);
    const botUsername = env.TELEGRAM_BOT_USERNAME || 'debteraibot';
    const portalLink = `https://t.me/${botUsername}?start=debtor_${token.token}`;

    const customerData = await query(
      `SELECT c.name, c.phone, c.phone_encrypted,
              dtl.chat_id as telegram_chat_id, dtl.telegram_id,
              p.business_name, p.full_name as shop_name
       FROM customers c
       JOIN profiles p ON p.id = $1
       LEFT JOIN debtor_telegram_links dtl ON dtl.customer_id = c.id AND dtl.owner_id = $1
       WHERE c.id = $2 AND c.owner_id = $1`,
      [ownerId, customerId]
    );

    if (customerData.rows.length === 0) {
      return notFound(res, 'Mijoz topilmadi');
    }

    const customer = customerData.rows[0];
    if (isEncrypted(customer.phone_encrypted)) {
      customer.phone = decrypt(customer.phone_encrypted, ownerId);
    }
    const shopName = customer.business_name || customer.shop_name;

    if (channel === 'telegram') {
      let chatId = customer.telegram_chat_id || customer.telegram_id;

      if (!chatId && customer.phone) {
        const phoneDigits = customer.phone.replace(/\D/g, '');
        const phoneMatch = await query(
          `SELECT telegram_id, phone FROM profiles
           WHERE telegram_id IS NOT NULL
             AND phone IS NOT NULL
             AND regexp_replace(phone, '\\D', '', 'g') = $1
           LIMIT 1`,
          [phoneDigits]
        );
        if (phoneMatch.rows.length > 0) {
          chatId = phoneMatch.rows[0].telegram_id;
        }
      }

      if (!chatId) {
        return error(res, 'Mijoz Telegram topilmadi. Avval qarz linkini telegram orqali yuborish uchun mijoz raqami bilan bog\'langan Telegram hisobi kerak', 400);
      }

      await sendTelegramMessage(
        chatId,
        `📋 <b>${escapeHtml(shopName)}</b>\n\n` +
        `Sizning shaxsiy qarz portalingiz:\n` +
        `${portalLink}\n\n` +
        `Bu link orqali:\n` +
        `• Qarzlaringizni ko'rishingiz\n` +
        `• To'lov so'rovi yuborishingiz\n` +
        `• Nizo bildirishingiz mumkin`
      );

      return success(res, { message: 'Link Telegram orqali yuborildi', data: { link: portalLink, channel: 'telegram' } });
    }

    if (channel === 'sms') {
      if (!customer.phone) {
        return error(res, 'Mijozning telefon raqami yo\'q', 400);
      }

      const smsMessage = `${shopName}: Qarzlaringizni ko'rish uchun: ${portalLink}`;
      const smsResult = await sendSMS(customer.phone, smsMessage);

      if (!smsResult.success) {
        return error(res, 'SMS yuborishda xatolik', 502);
      }

      return success(res, { message: 'Link SMS orqali yuborildi', data: { link: portalLink, channel: 'sms' } });
    }

    if (channel === 'whatsapp') {
      if (!customer.phone) {
        return error(res, 'Mijozning telefon raqami yo\'q', 400);
      }

      const waTemplate = env.WHATSAPP_TEMPLATE_INVITE;
      if (!waTemplate) {
        return error(res, 'WhatsApp template sozlanmagan (WHATSAPP_TEMPLATE_INVITE)', 400);
      }

      const waResult = await sendWhatsAppTemplate(customer.phone, waTemplate, [shopName, portalLink]);

      if (!waResult.success) {
        return error(res, `WhatsApp yuborishda xatolik: ${waResult.error}`, 502);
      }

      return success(res, { message: 'Link WhatsApp orqali yuborildi', data: { link: portalLink, channel: 'whatsapp' } });
    }

    return error(res, 'Channel "telegram", "whatsapp" yoki "sms" bo\'lishi kerak', 400);
  } catch (err: any) {
    error(res, err.message, err.statusCode || 500);
  }
}

// === Telegram QR Deep Link endpoints ===

export async function getQRDeepLink(req: Request, res: Response) {
  try {
    const ownerId = req.user!.userId;
    const botUsername = env.TELEGRAM_BOT_USERNAME || 'debteraibot';
    const deepLink = `https://t.me/${botUsername}?start=shop_${ownerId}`;

    success(res, {
      data: {
        deep_link: deepLink,
        qr_content: deepLink,
        owner_id: ownerId,
        instructions: 'Bu linkni QR kodga aylantiring. Mijozlar skanerlaganda botga ulanadi va qarzlarini ko\'radi.',
      },
    });
  } catch (err: any) {
    error(res, err.message, 500);
  }
}

export async function getLinkedDebtors(req: Request, res: Response) {
  try {
    const ownerId = req.user!.userId;

    const result = await query(
      `SELECT dtl.id, dtl.telegram_id, dtl.telegram_name, dtl.customer_id,
              dtl.created_at, c.name as customer_name
       FROM debtor_telegram_links dtl
       LEFT JOIN customers c ON c.id = dtl.customer_id
       WHERE dtl.owner_id = $1
       ORDER BY dtl.created_at DESC`,
      [ownerId]
    );

    success(res, { data: result.rows });
  } catch (err: any) {
    error(res, err.message, 500);
  }
}

export async function linkDebtorToCustomer(req: Request, res: Response) {
  try {
    const ownerId = req.user!.userId;
    const { linkId } = req.params;
    const { customer_id } = req.body;

    const result = await query(
      `UPDATE debtor_telegram_links SET customer_id = $1
       WHERE id = $2 AND owner_id = $3
       RETURNING *`,
      [customer_id, linkId, ownerId]
    );

    if (result.rows.length === 0) {
      return notFound(res, 'Bog\'lanma topilmadi');
    }

    success(res, { message: 'Mijoz bog\'landi', data: result.rows[0] });
  } catch (err: any) {
    error(res, err.message, 500);
  }
}
