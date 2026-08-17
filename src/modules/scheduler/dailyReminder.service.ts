import { query } from '../../config/database';
import { env } from '../../config/env';
import { logger } from '../../utils/logger';
import { formatMoney } from '../../utils/money';
import { fifoPaidDebtsCte, fifoPaidForDebt } from '../../utils/debtBalance';
import { sendTelegramMessage } from '../telegram-bot/bot.service';
import { NotificationsService } from '../notifications/notifications.service';
import { chatCompletion } from '../ai/groq.client';
import { grantBonusTransactions } from '../subscription/subscription.service';

const TIMEZONE = 'Asia/Tashkent';
const WEEKEND_TIME = '09:30';
const EVENING_TIME = '18:00';
const CHURN_TIME = '13:00';
const CHURN_DAYS = 7;
const CHURN_BONUS_TRANSACTIONS = 5;
const NEW_USER_DAYS = 3;
const AI_INSIGHT_PROBABILITY = 0.2;

const notificationsService = new NotificationsService();

export interface DigestData {
  currency: string;
  dueToday: Array<{ id: string; name: string; amount: number }>;
  overdue: Array<{ id: string; name: string; amount: number; due_date: string }>;
  totalDebt: number;
  totalPaid: number;
  debtorsCount: number;
  activeCustomers: number;
  transactionCount: number;
}

export interface MorningParams {
  name: string;
  weekdayEmoji: string;
  insight: string | null;
  digest: DigestData;
}

export interface EveningParams {
  name: string;
  digest: DigestData;
  morningScenario: 'due' | 'overdue' | 'none';
}

export interface WeeklyParams {
  name: string;
  currency: string;
  paidThisWeek: number;
  paidCount: number;
  collectedThisWeek: number;
  remainingDebt: number;
  debtorsCount: number;
}

export function buildWeeklyMessage(params: WeeklyParams): string {
  return (
    `📊 <b>Haftalik hisobot — ${escapeHtml(params.name)}</b>\n\n` +
    `✅ Bu hafta to'langan: <b>${formatMoney(params.paidThisWeek, params.currency)}</b> (${params.paidCount} ta to'lov)\n` +
    `💰 Qo'shilgan qarz: <b>${formatMoney(params.collectedThisWeek, params.currency)}</b>\n` +
    `📌 Qolgan jami qarz: <b>${formatMoney(params.remainingDebt, params.currency)}</b>\n` +
    `👥 Qarzdorlar: ${params.debtorsCount}\n\n` +
    `Reytingingiz yaxshilanishda davom eting! 🚀`
  );
}

/**
 * Get current time in Tashkent as { time: 'HH:MM', weekday: 'Sat' }
 */
export function tashkentNow(): { time: string; weekday: string } {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: TIMEZONE,
    hour: '2-digit',
    minute: '2-digit',
    weekday: 'short',
    hour12: false,
  }).formatToParts(new Date());

  const values: Record<string, string> = {};
  for (const part of parts) values[part.type] = part.value;

  return { time: values.hour + ':' + values.minute, weekday: values.weekday };
}

export function isWeekend(weekday: string): boolean {
  return weekday === 'Sat' || weekday === 'Sun';
}

const WEEKDAY_EMOJIS: Record<string, string> = {
  Mon: '🌅',
  Tue: '📈',
  Wed: '📚',
  Thu: '🌞',
  Fri: '🎉',
  Sat: '🎈',
  Sun: '☀️',
};

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/**
 * Pure message builders — kept dependency-free for unit tests.
 */

export function buildMorningMessage(params: MorningParams): { text: string; scenario: 'new_user' | 'due' | 'overdue' | 'none' } {
  const { name, weekdayEmoji, insight, digest } = params;
  const lang = 'uz';

  let scenario: 'new_user' | 'due' | 'overdue' | 'none' = 'none';
  let text = '';

  const hasDue = digest.dueToday.length > 0;
  const hasOverdue = digest.overdue.length > 0;
  const hasDebt = digest.totalDebt > 0;
  const isNew = digest.transactionCount === 0;

  if (isNew) {
    scenario = 'new_user';
    text =
      `${weekdayEmoji} <b>Assalomu alaykum, ${escapeHtml(name)}!</b>\n` +
      `Debter AI'ga xush kelibsiz! 🎉\n\n` +
      `Qarz boshqaruvini bizga topshiring — har kuni ertalab eng muhim eslatmalarni yuboramiz.\n\n` +
      `📌 Bugun bitta mijozdan qarz olganingizda qo'shing va kuzatib boring.`;
  } else if (hasDue && !hasOverdue) {
    scenario = 'due';
    const rows = digest.dueToday.slice(0, 3).map((d) =>
      `👤 ${escapeHtml(d.name)} — <b>${formatMoney(d.amount, digest.currency)}</b>`
    ).join('\n');
    text =
      `${weekdayEmoji} <b>Assalomu alaykum, ${escapeHtml(name)}!</b>\n` +
      `Bugun ${digest.dueToday.length} ta qarz muddati keldi ⏰\n\n` +
      rows +
      (digest.dueToday.length > 3 ? `\n… va yana ${digest.dueToday.length - 3} ta` : '') +
      `\n\nQarz eslatmasini yuborishni unutmang 📲`;
  } else if (hasOverdue) {
    scenario = 'overdue';
    const rows = digest.overdue.slice(0, 3).map((d) =>
      `👤 ${escapeHtml(d.name)} — <b>${formatMoney(d.amount, digest.currency)}</b> (muddati: ${d.due_date})`
    ).join('\n');
    text =
      `${weekdayEmoji} <b>${escapeHtml(name)}, diqqat!</b> ⚠️\n` +
      `${digest.overdue.length} ta muddati o'tgan qarzingiz bor.\n\n` +
      rows +
      (digest.overdue.length > 3 ? `\n… va yana ${digest.overdue.length - 3} ta` : '') +
      `\n\nTo'lovni so'rash vaqti keldi!`;
  } else if (hasDebt) {
    scenario = 'none';
    text =
      `${weekdayEmoji} <b>Xayrli tong, ${escapeHtml(name)}!</b>\n` +
      `Bugun muddati keladigan qarz yo'q ✅\n\n` +
      `💼 Jami qarzingiz: <b>${formatMoney(digest.totalDebt, digest.currency)}</b>\n` +
      `👥 Qarzdorlar: ${digest.debtorsCount}`;
  } else {
    scenario = 'none';
    text =
      `${weekdayEmoji} <b>Xayrli tong, ${escapeHtml(name)}!</b>\n` +
      `Hozircha ochiq qarzlaringiz yo'q ✅\n\n` +
      `Bugun ham qarz boshqaruvi bo'yicha yoningizdamiz.`;
  }

  if (insight && (scenario === 'due' || scenario === 'overdue' || scenario === 'none')) {
    text += `\n\n💡 <i>AI maslahat:</i> ${insight}`;
  }

  return { text, scenario };
}

export function buildMorningKeyboard(scenario: 'new_user' | 'due' | 'overdue' | 'none', digest: DigestData): Array<Array<{ text: string; callback_data: string }>> {
  const mainMenu = [{ text: '🏠 Asosiy menyu', callback_data: 'daily_menu' }];

  if (scenario === 'new_user') {
    return [mainMenu];
  }

  const linkRow = (digest.dueToday[0] || digest.overdue[0]);
  const buttons: Array<Array<{ text: string; callback_data: string }>> = [];

  if (scenario === 'overdue' && linkRow) {
    buttons.push([
      { text: '📨 Eslatma yuborish', callback_data: `daily_remind:${linkRow.id}` },
      { text: '🔗 Qarz link yuborish', callback_data: `daily_link:${linkRow.id}` },
    ]);
  } else if (scenario === 'due' && linkRow) {
    buttons.push([{ text: '🔗 Qarz link yuborish', callback_data: `daily_link:${linkRow.id}` }]);
  }

  if (scenario === 'none') {
    buttons.push([{ text: '➕ Yangi qarz qo\'shish', callback_data: 'daily_add' }]);
  }

  buttons.push(mainMenu);
  return buttons;
}

export function buildEveningMessage(params: EveningParams): string {
  const { name, digest, morningScenario } = params;

  if (morningScenario === 'overdue') {
    const top = digest.overdue[0];
    return (
      `⏰ <b>${escapeHtml(name)}, ertalabki eslatmaga javob yo'q.</b>\n` +
      (top ? `👤 ${escapeHtml(top.name)} — <b>${formatMoney(top.amount, digest.currency)}</b> muddati o'tgan.\n` : '') +
      `Hali ham to'lov qayd etilmadi. Eslatmani bugun yuboring 📲`
    );
  }

  const top = digest.dueToday[0] || digest.overdue[0];
  return (
    `⏰ <b>${escapeHtml(name)}, kechgacha eslatib qo'yamiz!</b>\n` +
    (top ? `Bugun muddati keladigan qarz: 👤 ${escapeHtml(top.name)} — <b>${formatMoney(top.amount, digest.currency)}</b>\n` : '') +
    `Eslatma yuborish yoki to'lovni qayd etishni unutmang.`
  );
}

export function buildEveningKeyboard(digest: DigestData): Array<Array<{ text: string; callback_data: string }>> {
  const buttons: Array<Array<{ text: string; callback_data: string }>> = [];
  const top = digest.overdue[0] || digest.dueToday[0];

  if (top) {
    buttons.push([
      { text: '📨 Eslatma yuborish', callback_data: `daily_remind:${top.id}` },
      { text: '🔗 Qarz link yuborish', callback_data: `daily_link:${top.id}` },
    ]);
  }
  buttons.push([{ text: '🏠 Asosiy menyu', callback_data: 'daily_menu' }]);
  return buttons;
}

export function buildWeeklyKeyboard(): Array<Array<{ text: string; callback_data: string }>> {
  return [
    [{ text: '📈 To\'liq hisobot', callback_data: 'daily_report' }],
    [{ text: '🏠 Asosiy menyu', callback_data: 'daily_menu' }],
  ];
}

export function buildChurnMessage(name: string): string {
  return (
    `🫂 <b>${escapeHtml(name)}, sizni sog'indik!</b>\n` +
    `${CHURN_DAYS} kun davomida Debter AI'ni ishlatmadingiz.\n\n` +
    `Biz qarzlaringizni nazorat qilishda yordam berishda davom etamiz:\n` +
    `• ⏰ Har kuni ertalab eslatmalar\n` +
    `• 🤖 AI yordamida qarz tahlili\n` +
    `• 📲 Telegram orqali to'lov so'rash\n\n` +
    `🎁 <b>Bonus:</b> sizga <b>${CHURN_BONUS_TRANSACTIONS} ta bepul tranzaksiya</b> hadya qildik!`
  );
}

/**
 * Fetch digest (due today / overdue / totals) for one user.
 */
export async function getDigest(ownerId: string): Promise<DigestData> {
  const [profileRes, result] = await Promise.all([
    query('SELECT currency FROM profiles WHERE id = $1', [ownerId]),
    query(
      `SELECT
         COALESCE(SUM(CASE WHEN t.type = 'debt' THEN t.amount ELSE 0 END), 0) as total_debt,
         COALESCE(SUM(CASE WHEN t.type = 'payment' THEN t.amount ELSE 0 END), 0) as total_paid,
         COUNT(DISTINCT t.customer_id) as debtors_count,
         COUNT(*) as tx_count
       FROM transactions t
       WHERE t.owner_id = $1`,
      [ownerId]
    ),
  ]);
  const row = result.rows[0] || {};
  const currency = profileRes.rows[0]?.currency || 'UZS';

  const [dueRows, overdueRows] = await Promise.all([
    query(
      `${fifoPaidDebtsCte()}
       SELECT d.id, c.name, d.amount
       FROM _debt d
       JOIN customers c ON c.id = d.customer_id
       LEFT JOIN _cust_paid cp ON cp.customer_id = d.customer_id
       WHERE d.due_date = CURRENT_DATE AND ${fifoPaidForDebt()} < d.amount
       ORDER BY d.amount DESC LIMIT 10`,
      [ownerId]
    ),
    query(
      `${fifoPaidDebtsCte()}
       SELECT d.id, c.name, d.amount, TO_CHAR(d.due_date, 'DD.MM') as due_date
       FROM _debt d
       JOIN customers c ON c.id = d.customer_id
       LEFT JOIN _cust_paid cp ON cp.customer_id = d.customer_id
       WHERE d.due_date < CURRENT_DATE AND ${fifoPaidForDebt()} < d.amount
       ORDER BY d.due_date ASC LIMIT 10`,
      [ownerId]
    ),
  ]);

  return {
    currency,
    dueToday: dueRows.rows.map((d: any) => ({ id: d.id, name: d.name, amount: Math.round(parseFloat(d.amount)) })),
    overdue: overdueRows.rows.map((d: any) => ({ id: d.id, name: d.name, amount: Math.round(parseFloat(d.amount)), due_date: d.due_date })),
    totalDebt: Math.round(parseFloat(row.total_debt) - parseFloat(row.total_paid)),
    totalPaid: Math.round(parseFloat(row.total_paid)),
    debtorsCount: parseInt(row.debtors_count) || 0,
    activeCustomers: parseInt(row.debtors_count) || 0,
    transactionCount: parseInt(row.tx_count) || 0,
  };
}

/**
 * Generate a short financial insight via Groq (best-effort, fallback message on failure).
 */
export async function generateInsight(digest: DigestData): Promise<string> {
  const prompt =
    `Sen qarz boshqaruv bo'yicha moliyaviy maslahatchisan. Quyidagi holat uchun o'zbek tilida, 2-3 jumlada qisqa amaliy tavsiya yoz (maksimal 200 belgi):\n` +
    `Bugun muddati keladigan qarzlar: ${digest.dueToday.length} ta, jami ${digest.dueToday.reduce((s, d) => s + d.amount, 0)} so'm\n` +
    `Muddati o'tganlar: ${digest.overdue.length} ta, jami ${digest.overdue.reduce((s, d) => s + d.amount, 0)} so'm\n` +
    `Umumiy ochiq qarz: ${digest.totalDebt} so'm\n` +
    `Qarzdorlar soni: ${digest.debtorsCount}\n\n` +
    `Faqat xabar matnini yoz, boshqa hech narsa qo'shma.`;

  try {
    const text = await chatCompletion([{ role: 'user', content: prompt }], {
      temperature: 0.7,
      max_tokens: 100,
    });
    const cleaned = text.trim().slice(0, 200);
    return cleaned || 'Qarzlaringizni muntazam kuzatib boring.';
  } catch (error: any) {
    logger.warn(`AI insight generation failed: ${error.message}`);
    return 'Qarzlaringizni muntazam kuzatib boring.';
  }
}

async function logReminder(userId: string, type: 'morning' | 'evening' | 'weekly' | 'churn', message: string, metadata: Record<string, any> = {}) {
  await query(
    `INSERT INTO daily_reminder_logs (user_id, type, message, metadata) VALUES ($1, $2, $3, $4)`,
    [userId, type, message, metadata]
  );
}

async function sendDigestPush(userId: string, title: string, body: string, data: Record<string, string>) {
  try {
    await notificationsService.sendPushNotification(userId, title, body, data);
  } catch (error: any) {
    logger.warn(`Push failed for user ${userId}: ${error.message}`);
  }
}

export function shouldSendAIInsight(): boolean {
  return Math.random() < AI_INSIGHT_PROBABILITY;
}

/**
 * Morning digest — runs every minute; only fires at each user's chosen time
 * (weekends: 09:30, weekdays: user reminder_time, default 09:00).
 */
export async function runMorningDigest(): Promise<void> {
  const { time, weekday } = tashkentNow();
  const weekend = isWeekend(weekday);

  if (weekend && time !== WEEKEND_TIME) return;
  if (!weekend && !['08:00', '09:00', '10:00'].includes(time)) return;

  const result = await query(
    `SELECT p.id, p.full_name, p.language, p.telegram_id, p.reminder_time, p.reminder_enabled
     FROM profiles p
     WHERE p.telegram_id IS NOT NULL
       AND p.reminder_enabled = true
       AND NOT EXISTS (
         SELECT 1 FROM daily_reminder_logs l
         WHERE l.user_id = p.id AND l.type = 'morning' AND l.sent_at::date = CURRENT_DATE
       )
       ${weekend ? '' : 'AND p.reminder_time = $1'}`,
    weekend ? [] : [time]
  );

  for (const user of result.rows) {
    try {
      const digest = await getDigest(user.id);
      const insight = shouldSendAIInsight() ? await generateInsight(digest) : null;
      const { text, scenario } = buildMorningMessage({
        name: user.full_name || 'Hurmatli foydalanuvchi',
        weekdayEmoji: WEEKDAY_EMOJIS[weekday] || '🌅',
        insight,
        digest,
      });
      const keyboard = buildMorningKeyboard(scenario, digest);

      await sendTelegramMessage(user.telegram_id, text, {
        parse_mode: 'HTML',
        reply_markup: { inline_keyboard: keyboard },
      });
      await logReminder(user.id, 'morning', text, { scenario, time });
      await sendDigestPush(
        user.id,
        scenario === 'new_user' ? 'Debter AI\'ga xush kelibsiz! 🎉' : 'Ertalabki eslatma ⏰',
        text.replace(/<[^>]*>/g, '').slice(0, 150),
        { type: 'daily_reminder', channel: 'debter_reminders' }
      );
    } catch (error: any) {
      logger.error(`Morning digest failed for user ${user.id}: ${error.message}`);
      await notifyAdminError(`Morning digest (${user.id}): ${error.message}`);
    }
  }
}

/**
 * Evening re-reminder at 18:00 for users who got a morning digest today
 * but have recorded no payment today.
 */
export async function runEveningResend(): Promise<void> {
  const { time, weekday } = tashkentNow();
  if (time !== EVENING_TIME || isWeekend(weekday)) return;

  const result = await query(
    `SELECT p.id, p.full_name, p.telegram_id
     FROM profiles p
     WHERE p.telegram_id IS NOT NULL AND p.reminder_enabled = true
       AND EXISTS (
         SELECT 1 FROM daily_reminder_logs l
         WHERE l.user_id = p.id AND l.type = 'morning' AND l.sent_at::date = CURRENT_DATE
           AND (l.metadata->>'scenario') IN ('due', 'overdue')
       )
       AND NOT EXISTS (
         SELECT 1 FROM daily_reminder_logs l2
         WHERE l2.user_id = p.id AND l2.type = 'evening' AND l2.sent_at::date = CURRENT_DATE
       )
       AND NOT EXISTS (
         SELECT 1 FROM transactions t
         WHERE t.owner_id = p.id AND t.type = 'payment' AND t.created_at::date = CURRENT_DATE
       )`
  );

  for (const user of result.rows) {
    try {
      const digest = await getDigest(user.id);
      const morningRows = await query(
        `SELECT metadata FROM daily_reminder_logs
         WHERE user_id = $1 AND type = 'morning' AND sent_at::date = CURRENT_DATE LIMIT 1`,
        [user.id]
      );
      const scenario = (morningRows.rows[0]?.metadata?.scenario as 'due' | 'overdue') || 'due';
      const text = buildEveningMessage({
        name: user.full_name || 'Hurmatli foydalanuvchi',
        digest,
        morningScenario: scenario,
      });

      await sendTelegramMessage(user.telegram_id, text, {
        parse_mode: 'HTML',
        reply_markup: { inline_keyboard: buildEveningKeyboard(digest) },
      });
      await logReminder(user.id, 'evening', text, { scenario });
      await sendDigestPush(
        user.id,
        'Bugungi qarzlarni unutmang ⏰',
        text.replace(/<[^>]*>/g, '').slice(0, 150),
        { type: 'daily_reminder', channel: 'debter_reminders' }
      );
    } catch (error: any) {
      logger.error(`Evening resend failed for user ${user.id}: ${error.message}`);
      await notifyAdminError(`Evening resend (${user.id}): ${error.message}`);
    }
  }
}

/**
 * Weekly report every Sunday 20:00 (Tashkent).
 */
export async function runWeeklyReport(): Promise<void> {
  const { time, weekday } = tashkentNow();
  if (time !== '20:00' || weekday !== 'Sun') return;

  const result = await query(
    `SELECT p.id, p.full_name, p.telegram_id
     FROM profiles p
     WHERE p.telegram_id IS NOT NULL AND p.reminder_enabled = true
       AND NOT EXISTS (
         SELECT 1 FROM daily_reminder_logs l
         WHERE l.user_id = p.id AND l.type = 'weekly'
           AND l.sent_at >= date_trunc('week', NOW())
       )`
  );

  for (const user of result.rows) {
    try {
      const week = await query(
        `SELECT
           COALESCE(SUM(CASE WHEN type = 'payment' THEN amount ELSE 0 END), 0) as paid_week,
           COUNT(CASE WHEN type = 'payment' THEN 1 END) as paid_count,
           COALESCE(SUM(CASE WHEN type = 'debt' THEN amount ELSE 0 END), 0) as debt_week
         FROM transactions
         WHERE owner_id = $1 AND created_at >= date_trunc('week', NOW())`,
        [user.id]
      );
      const totals = await getDigest(user.id);

      const text = buildWeeklyMessage({
        name: user.full_name || 'Foydalanuvchi',
        currency: totals.currency,
        paidThisWeek: parseFloat(week.rows[0]?.paid_week) || 0,
        paidCount: parseInt(week.rows[0]?.paid_count) || 0,
        collectedThisWeek: parseFloat(week.rows[0]?.debt_week) || 0,
        remainingDebt: totals.totalDebt,
        debtorsCount: totals.debtorsCount,
      });

      await sendTelegramMessage(user.telegram_id, text, {
        parse_mode: 'HTML',
        reply_markup: { inline_keyboard: buildWeeklyKeyboard() },
      });
      await logReminder(user.id, 'weekly', text);
      await sendDigestPush(
        user.id,
        'Haftalik hisobotingiz tayyor 📊',
        text.replace(/<[^>]*>/g, '').slice(0, 150),
        { type: 'weekly_report', channel: 'debter_reminders' }
      );
    } catch (error: any) {
      logger.error(`Weekly report failed for user ${user.id}: ${error.message}`);
      await notifyAdminError(`Weekly report (${user.id}): ${error.message}`);
    }
  }
}

/**
 * Churn prevention — daily at 13:00: users inactive for 7+ days get a
 * re-engagement message and a gift of free transactions.
 */
export async function runChurnCheck(): Promise<void> {
  const { time, weekday } = tashkentNow();
  if (time !== CHURN_TIME || isWeekend(weekday)) return;

  const result = await query(
    `SELECT p.id, p.full_name, p.telegram_id, p.created_at,
            GREATEST(
              p.created_at,
              COALESCE((SELECT MAX(t.created_at) FROM transactions t WHERE t.owner_id = p.id), p.created_at)
            ) as last_activity
     FROM profiles p
     WHERE p.telegram_id IS NOT NULL AND p.reminder_enabled = true
       AND (EXISTS (SELECT 1 FROM transactions t WHERE t.owner_id = p.id)
         OR EXISTS (SELECT 1 FROM customers c WHERE c.owner_id = p.id))
       AND GREATEST(
              p.created_at,
              COALESCE((SELECT MAX(t.created_at) FROM transactions t WHERE t.owner_id = p.id), p.created_at)
           ) < NOW() - INTERVAL '${CHURN_DAYS} days'
       AND NOT EXISTS (
         SELECT 1 FROM daily_reminder_logs l
         WHERE l.user_id = p.id AND l.type = 'churn'
           AND l.sent_at > NOW() - INTERVAL '${CHURN_DAYS} days'
       )`
  );

  for (const user of result.rows) {
    try {
      const text = buildChurnMessage(user.full_name || 'Foydalanuvchi');

      await sendTelegramMessage(user.telegram_id, text, {
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [
            [{ text: '🏠 Asosiy menyu', callback_data: 'daily_menu' }],
            [{ text: '➕ Yangi qarz qo\'shish', callback_data: 'daily_add' }],
          ],
        },
      });
      await grantBonusTransactions(user.id, CHURN_BONUS_TRANSACTIONS);
      await logReminder(user.id, 'churn', text, { bonus: CHURN_BONUS_TRANSACTIONS });
      await sendDigestPush(
        user.id,
        'Debter AI: qaytib kelganingizdan xursandmiz! 🎉',
        `${CHURN_BONUS_TRANSACTIONS} ta bepul tranzaksiya hadya qildik.`,
        { type: 'churn_gift', channel: 'debter_reminders' }
      );
      logger.info(`Churn gift sent to ${user.id} (${CHURN_BONUS_TRANSACTIONS} bonus transactions)`);
    } catch (error: any) {
      logger.error(`Churn check failed for user ${user.id}: ${error.message}`);
      await notifyAdminError(`Churn check (${user.id}): ${error.message}`);
    }
  }
}

/**
 * Send a due-debt reminder to the debtor right away (used by the owner's
 * "Eslatma yuborish" / "Qarz link yuborish" buttons).
 *
 * "Qarz link" messages carry a real `debtor_<token>` deep link so the debtor
 * opens their personal portal. If the debtor is not linked to Telegram yet,
 * the message is delivered to the owner's chat (to forward/copy) instead of
 * silently being dropped or misrouted to the owner's own Telegram.
 */
export async function sendDebtorReminderNow(
  ownerId: string,
  debtId: string,
  withLink: boolean
): Promise<{ sent: boolean; customer_name?: string; delivered_to_owner?: boolean }> {
  const result = await query(
    `SELECT t.id, t.amount, t.owner_id,
            c.id as customer_id, c.name as customer_name,
            dtl.telegram_id as customer_telegram_id, dtl.chat_id as customer_chat_id,
            p.telegram_id as owner_telegram_id, p.full_name as owner_name, p.currency
     FROM transactions t
     JOIN customers c ON c.id = t.customer_id
     JOIN profiles p ON p.id = t.owner_id
     LEFT JOIN debtor_telegram_links dtl ON dtl.customer_id = c.id AND dtl.owner_id = t.owner_id
     WHERE t.id = $1 AND t.owner_id = $2 AND t.type = 'debt'`,
    [debtId, ownerId]
  );

  if (result.rows.length === 0) {
    throw Object.assign(new Error('Qarz topilmadi'), { statusCode: 404 });
  }

  const debt = result.rows[0];
  const currency = debt.currency || 'UZS';
  const customerTelegramId = debt.customer_telegram_id || debt.customer_chat_id;

  let text =
    `Assalomu alaykum, ${debt.customer_name}! ${debt.owner_name || 'Debter AI foydalanuvchisi'} sizga eslatma yubormoqda.\n` +
    `Qarzingiz: <b>${formatMoney(parseFloat(debt.amount), currency)}</b>. Iltimos, to'lovni amalga oshiring.`;

  if (withLink) {
    // Generate a fresh personal-portal deep link for this customer.
    const { generateAccessToken } = await import('../debtor-portal/debtor.service');
    const token = await generateAccessToken(debt.owner_id, debt.customer_id, undefined, 30);
    const botUsername = env.TELEGRAM_BOT_USERNAME || 'debteraibot';
    const deepLink = `https://t.me/${botUsername}?start=debtor_${token.token}`;
    text += `\n\n🔗 Qarzingizni ko'rish va onlayn to'lash: ${deepLink}`;
  }

  // Linked debtor → DM them directly. Otherwise deliver to the owner so the
  // link can be copied/forwarded to the debtor by any channel.
  const recipient = customerTelegramId || debt.owner_telegram_id;
  await sendTelegramMessage(recipient, text, { parse_mode: 'HTML' });

  await query(
    `INSERT INTO reminders (owner_id, debt_id, customer_id, channel, message, scheduled_time, status, sent_at)
     VALUES ($1, $2, $3, 'telegram', $4, NOW(), 'sent', NOW())`,
    [debt.owner_id, debtId, debt.customer_id, text]
  );

  return {
    sent: true,
    customer_name: debt.customer_name,
    delivered_to_owner: !customerTelegramId,
  };
}

async function notifyAdminError(detail: string): Promise<void> {
  if (!env.ADMIN_TELEGRAM_ID) return;
  try {
    await sendTelegramMessage(
      env.ADMIN_TELEGRAM_ID,
      `⚠️ <b>Debter AI eslatma tizimi xatosi</b>\n<code>${escapeHtml(detail)}</code>`
    );
  } catch (error: any) {
    logger.error(`Admin alert failed: ${error.message}`);
  }
}
