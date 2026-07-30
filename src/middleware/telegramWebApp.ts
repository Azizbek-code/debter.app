import crypto from 'crypto';
import { Request, Response, NextFunction } from 'express';
import { query } from '../config/database';
import { env } from '../config/env';
import { unauthorized } from '../utils/apiResponse';
import { hashPassword } from '../utils/hash';

export function authenticateTMA(req: Request, res: Response, next: NextFunction): void {
  let initData = req.headers['x-telegram-init-data'] as string || req.body?.init_data;

  if (!initData) {
    const authHeader = req.headers.authorization;
    if (authHeader?.startsWith('tma ')) {
      initData = authHeader.slice(4);
    }
  }

  if (!initData) {
    unauthorized(res, 'Telegram initData taqdim etilmagan');
    return;
  }

  const botToken = env.TELEGRAM_BOT_TOKEN;
  if (!botToken) {
    unauthorized(res, 'Telegram bot sozlanmagan');
    return;
  }

  try {
    const params = new URLSearchParams(initData);
    const hash = params.get('hash');

    if (!hash) {
      unauthorized(res, 'Telegram hash topilmadi');
      return;
    }

    // Build data_check_string: all key=value pairs except hash, sorted alphabetically, joined by \n
    const dataCheckPairs: string[] = [];
    for (const [key, value] of params.entries()) {
      if (key !== 'hash') {
        dataCheckPairs.push(`${key}=${value}`);
      }
    }
    dataCheckPairs.sort();
    const dataCheckString = dataCheckPairs.join('\n');

    // Verify HMAC-SHA256 signature
    const secretKey = crypto.createHmac('sha256', 'WebAppData').update(botToken).digest();
    const computedHash = crypto.createHmac('sha256', secretKey).update(dataCheckString).digest('hex');

    if (computedHash !== hash) {
      unauthorized(res, 'Telegram imzo noto\'g\'ri');
      return;
    }

    // Check auth_date is not older than 1 hour
    const authDate = params.get('auth_date');
    if (!authDate) {
      unauthorized(res, 'auth_date topilmadi');
      return;
    }

    const authAge = Math.floor(Date.now() / 1000) - parseInt(authDate, 10);
    if (authAge > 3600) {
      unauthorized(res, 'Telegram autentifikatsiya muddati o\'tgan');
      return;
    }

    // Extract user info
    const userParam = params.get('user');
    if (!userParam) {
      unauthorized(res, 'Foydalanuvchi ma\'lumotlari topilmadi');
      return;
    }

    const telegramUser = JSON.parse(decodeURIComponent(userParam));

    // Find or create user in DB
    findOrCreateUser(telegramUser)
      .then((dbUser) => {
        req.user = { userId: dbUser.id, role: dbUser.role };
        (req as any).telegramUser = telegramUser;
        next();
      })
      .catch((error) => {
        unauthorized(res, 'Foydalanuvchi yaratishda xatolik');
      });
  } catch (error) {
    unauthorized(res, 'Telegram initData noto\'g\'ri');
  }
}

async function findOrCreateUser(telegramUser: {
  id: number;
  first_name?: string;
  last_name?: string;
  username?: string;
}): Promise<{ id: string; role: string }> {
  const telegramId = telegramUser.id.toString();

  // Try to find existing user
  const existing = await query(
    'SELECT id, role FROM profiles WHERE telegram_id = $1',
    [telegramId]
  );

  if (existing.rows.length > 0) {
    return existing.rows[0];
  }

  // Create new user
  const fullName = [telegramUser.first_name, telegramUser.last_name].filter(Boolean).join(' ') || 'Telegram User';
  const email = `tg_${telegramUser.id}@debter.app`;
  const randomPassword = crypto.randomBytes(32).toString('hex');
  const passwordHash = await hashPassword(randomPassword);

  const result = await query(
    `INSERT INTO profiles (email, password_hash, full_name, telegram_id, role)
     VALUES ($1, $2, $3, $4, 'shop_owner')
     RETURNING id, role`,
    [email, passwordHash, fullName, telegramId]
  );

  return result.rows[0];
}
