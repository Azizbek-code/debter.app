import fs from 'fs';
import path from 'path';
import { query } from '../../config/database';
import { env } from '../../config/env';
import { logger } from '../../utils/logger';
import { sendTelegramMessage } from './bot.service';

const APP_VERSION = JSON.parse(
  fs.readFileSync(path.join(process.cwd(), 'package.json'), 'utf-8')
).version as string;

// Yangi versiya chiqqanda bu yerga yozuv qo'shing (version -> qisqa changelog).
// Yozuv faqat bir marta yuboriladi — keyingi qayta ishga tushirishlarda takrorlanmaydi.
const UPDATE_MESSAGES: Record<string, string> = {
  '1.0.0': [
    '• 🎤 Ovozli buyruqlar endi to\'g\'ri ishlaydi — transkripsiya va tasdiqlash qo\'shildi',
    '• 👥 Mavjud mijozlarga avtomatik moslashadi (masalan: "Azizbek" → "Azizbek usta")',
    '• 📊 Statistika va AI tahlillar tuzatildi',
    '• ⚡ Umumiy barqarorlik yaxshilandi',
  ].join('\n'),
};

function escapeHtml(str: string): string {
  return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export async function runUpdateNotifier(): Promise<void> {
  if (!env.TELEGRAM_BOT_TOKEN) return;
  if (!UPDATE_MESSAGES[APP_VERSION]) return;

  try {
    await query(
      `CREATE TABLE IF NOT EXISTS app_config (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`
    );

    const last = await query('SELECT value FROM app_config WHERE key = $1', [
      'last_update_notified_version',
    ]);
    if (last.rows.length > 0 && last.rows[0].value === APP_VERSION) return;

    const users = await query(
      `SELECT telegram_id, full_name FROM profiles
       WHERE telegram_id IS NOT NULL AND role IN ($1, $2)`,
      ['shop_owner', 'admin']
    );

    let sent = 0;
    for (const user of users.rows) {
      try {
        const name = escapeHtml(user.full_name || 'do\'stim');
        await sendTelegramMessage(
          user.telegram_id,
          `Assalomu alaykum, <b>${name}</b>! 🤖\n\n` +
          `📢 <b>Debter bot yangilandi!</b>\n\n` +
          `${UPDATE_MESSAGES[APP_VERSION]}\n\n` +
          `Savollaringiz bo\'lsa /yordam buyrug\'ini yuboring.`
        );
        sent++;
      } catch (err: any) {
        logger.error(`Update broadcast failed for ${user.telegram_id}: ${err.message}`);
      }
    }

    await query(
      `INSERT INTO app_config (key, value) VALUES ($1, $2)
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
      ['last_update_notified_version', APP_VERSION]
    );

    logger.info(`Update broadcast sent to ${sent} users for version ${APP_VERSION}`);
  } catch (err: any) {
    logger.error(`Update notifier error: ${err.message}`);
  }
}
