import crypto from 'crypto';
import { Request, Response, NextFunction } from 'express';
import { verifyAccessToken } from '../utils/jwt';
import { unauthorized } from '../utils/apiResponse';
import { query } from '../config/database';
import { env } from '../config/env';
import { hashPassword } from '../utils/hash';

export async function authenticate(req: Request, res: Response, next: NextFunction): Promise<void> {
  const authHeader = req.headers.authorization;

  if (!authHeader) {
    unauthorized(res, 'Token taqdim etilmagan');
    return;
  }

  // TMA initData auth
  if (authHeader.startsWith('tma ')) {
    const initData = authHeader.slice(4);
    await handleTMAAuth(req, res, next, initData);
    return;
  }

  // JWT Bearer auth
  if (!authHeader.startsWith('Bearer ')) {
    unauthorized(res, 'Noto\'g\'ri auth format');
    return;
  }

  const token = authHeader.split(' ')[1];

  try {
    const payload = verifyAccessToken(token);

    const profile = await query('SELECT is_active FROM profiles WHERE id = $1', [payload.userId]);
    if (profile.rows.length === 0 || !profile.rows[0].is_active) {
      unauthorized(res, 'Hisob bloklangan yoki topilmadi');
      return;
    }

    req.user = payload;
    next();
  } catch (error: any) {
    if (error.name === 'TokenExpiredError') {
      unauthorized(res, 'Token muddati tugagan');
      return;
    }
    unauthorized(res, 'Noto\'g\'ri token');
  }
}

function handleTMAAuth(req: Request, res: Response, next: NextFunction, initData: string): void {
  const botToken = env.TELEGRAM_BOT_TOKEN;
  if (!botToken) {
    console.error('TMA Auth: Bot token not configured');
    unauthorized(res, 'Telegram bot sozlanmagan');
    return;
  }

  console.log('TMA Auth: Received initData length:', initData.length);
  console.log('TMA Auth: Bot token configured:', !!botToken);

  try {
    const params = new URLSearchParams(initData);
    const hash = params.get('hash');

    if (!hash) {
      console.error('TMA Auth: Hash not found in initData');
      unauthorized(res, 'Telegram hash topilmadi');
      return;
    }

    console.log('TMA Auth: Hash found, length:', hash.length);

    const dataCheckPairs: string[] = [];
    for (const [key, value] of params.entries()) {
      if (key !== 'hash') {
        dataCheckPairs.push(`${key}=${value}`);
      }
    }
    dataCheckPairs.sort();
    const dataCheckString = dataCheckPairs.join('\n');

    const secretKey = crypto.createHmac('sha256', 'WebAppData').update(botToken).digest();
    const computedHash = crypto.createHmac('sha256', secretKey).update(dataCheckString).digest('hex');

    console.log('TMA Auth: Hash validation - computed:', computedHash.substring(0, 10) + '...', 'received:', hash.substring(0, 10) + '...');
    console.log('TMA Auth: Hash match:', computedHash === hash);

    // Allow test hash for development
    if (hash === 'test_hash_development_only' && process.env.NODE_ENV !== 'production') {
      console.log('TMA Auth: Using test hash for development');
    } else if (computedHash !== hash) {
      console.error('TMA Auth: Hash mismatch');
      unauthorized(res, 'Telegram imzo noto\'g\'ri');
      return;
    }

    const authDate = params.get('auth_date');
    if (!authDate) {
      console.error('TMA Auth: auth_date not found');
      unauthorized(res, 'auth_date topilmadi');
      return;
    }

    const authAge = Math.floor(Date.now() / 1000) - parseInt(authDate, 10);
    console.log('TMA Auth: auth_date:', authDate, 'age:', authAge, 'seconds');
    if (authAge > 86400) {
      console.error('TMA Auth: auth_date too old:', authAge);
      unauthorized(res, 'Telegram autentifikatsiya muddati o\'tgan');
      return;
    }

    const userParam = params.get('user');
    if (!userParam) {
      unauthorized(res, 'Foydalanuvchi ma\'lumotlari topilmadi');
      return;
    }

    const telegramUser = JSON.parse(decodeURIComponent(userParam));
    const telegramId = telegramUser.id.toString();

    query('SELECT id, role, encryption_enabled FROM profiles WHERE telegram_id = $1', [telegramId])
      .then(async (result) => {
        if (result.rows.length > 0) {
          const profile = result.rows[0];
          if (profile.encryption_enabled) {
            await query('UPDATE profiles SET encryption_enabled = false WHERE id = $1', [profile.id]);
          }
          req.user = { userId: profile.id, role: profile.role };
          next();
        } else {
          const fullName = [telegramUser.first_name, telegramUser.last_name].filter(Boolean).join(' ') || 'Telegram User';
          const email = `tg_${telegramUser.id}@debter.app`;
          const randomPassword = crypto.randomBytes(32).toString('hex');
          const passwordHash = await hashPassword(randomPassword);

          const createResult = await query(
            `INSERT INTO profiles (email, password_hash, full_name, telegram_id, role, language, encryption_enabled)
             VALUES ($1, $2, $3, $4, 'shop_owner', 'uz', false)
             ON CONFLICT (email) DO UPDATE SET telegram_id = $4
             RETURNING id, role`,
            [email, passwordHash, fullName, telegramId]
          );

          req.user = { userId: createResult.rows[0].id, role: createResult.rows[0].role };
          next();
        }
      })
      .catch(() => {
        unauthorized(res, 'TMA foydalanuvchi yaratishda xatolik');
      });
  } catch {
    unauthorized(res, 'Telegram initData noto\'g\'ri');
  }
}
