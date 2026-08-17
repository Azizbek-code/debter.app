import cron from 'node-cron';
import { query } from '../../config/database';
import { logger } from '../../utils/logger';
import { sendTelegramReminder } from '../telegram-bot/bot.service';
import { sendSMS } from '../../utils/sms';
import { sendWhatsAppTemplate } from '../../utils/whatsapp';
import { env } from '../../config/env';
import { generateReminderPrompt, getRecommendedTone } from '../reminders/reminder-prompts';
import { chatCompletion } from '../ai/groq.client';
import { ReputationService } from '../reputation/reputation.service';
import {
  runMorningDigest,
  runEveningResend,
  runWeeklyReport,
  runChurnCheck,
} from './dailyReminder.service';

/**
 * Start all scheduled jobs
 */
export function startScheduler(): void {
  logger.info('Starting cron scheduler...');

  // Job 1: Every minute — process pending reminders
  cron.schedule('* * * * *', async () => {
    try {
      await processPendingReminders();
    } catch (error: any) {
      logger.error(`Reminder processing job failed: ${error.message}`);
    }
  });

  // Job 2: Every day at 9:00 AM — auto-generate AI reminders for overdue debts
  cron.schedule('0 9 * * *', async () => {
    try {
      await generateAutoReminders();
    } catch (error: any) {
      logger.error(`Auto-reminder generation job failed: ${error.message}`);
    }
  });

  // Job 3: Every day at 3:00 AM — recalculate reputation scores
  cron.schedule('0 3 * * *', async () => {
    try {
      const reputationService = new ReputationService();
      const count = await reputationService.recalculateAll();
      logger.info(`Reputation scores recalculated for ${count} users`);
    } catch (error: any) {
      logger.error(`Reputation recalculation job failed: ${error.message}`);
    }
  });

  // Job 4: Every minute — daily morning digest (self-timed by Tashkent clock)
  cron.schedule('* * * * *', async () => {
    try {
      await runMorningDigest();
    } catch (error: any) {
      logger.error(`Morning digest job failed: ${error.message}`);
    }
  });

  // Job 5: Every minute — evening re-reminder for unread morning digests
  cron.schedule('* * * * *', async () => {
    try {
      await runEveningResend();
    } catch (error: any) {
      logger.error(`Evening resend job failed: ${error.message}`);
    }
  });

  // Job 6: Every minute — weekly report (Sunday 20:00 Tashkent)
  cron.schedule('* * * * *', async () => {
    try {
      await runWeeklyReport();
    } catch (error: any) {
      logger.error(`Weekly report job failed: ${error.message}`);
    }
  });

  // Job 7: Every minute — churn-prevention check for inactive users
  cron.schedule('* * * * *', async () => {
    try {
      await runChurnCheck();
    } catch (error: any) {
      logger.error(`Churn check job failed: ${error.message}`);
    }
  });

  logger.info('Cron scheduler started: reminder processing, daily digest, evening resend, weekly report, churn check, auto-reminders, reputation recalc');
}

/**
 * Process pending reminders that are due
 */
async function processPendingReminders(): Promise<void> {
  const pendingReminders = await query(
    `SELECT r.id, r.owner_id, r.customer_id, r.debt_id, r.channel, r.message, r.scheduled_time,
            c.name as customer_name, c.phone as customer_phone,
            dtl.telegram_id as customer_telegram_id,
            p.telegram_id as owner_telegram_id
     FROM reminders r
     JOIN customers c ON c.id = r.customer_id
     JOIN profiles p ON p.id = r.owner_id
     LEFT JOIN debtor_telegram_links dtl ON dtl.customer_id = c.id AND dtl.owner_id = r.owner_id
     WHERE r.status = 'pending' AND r.scheduled_time <= NOW()
     ORDER BY r.scheduled_time ASC
     LIMIT 50`
  );

  if (pendingReminders.rows.length === 0) return;

  logger.info(`Processing ${pendingReminders.rows.length} pending reminders`);

  for (const reminder of pendingReminders.rows) {
    try {
      await processReminder(reminder);
    } catch (error: any) {
      logger.error(`Failed to process reminder ${reminder.id}: ${error.message}`);
      await markReminderFailed(reminder.id, error.message);
    }
  }
}

/**
 * Process a single reminder based on its channel
 */
async function processReminder(reminder: any): Promise<void> {
  switch (reminder.channel) {
    case 'telegram':
      await processTelegramReminder(reminder);
      break;

    case 'sms':
      await processSmsReminder(reminder);
      break;

    case 'whatsapp':
      await processWhatsAppReminder(reminder);
      break;

    default:
      logger.warn(`Unknown channel '${reminder.channel}' for reminder ${reminder.id}`);
      await markReminderFailed(reminder.id, `Unknown channel: ${reminder.channel}`);
      break;
  }
}

/**
 * Process a Telegram reminder
 */
async function processTelegramReminder(reminder: any): Promise<void> {
  // Try customer's telegram_id first, then owner's telegram_id
  const telegramId = reminder.customer_telegram_id || reminder.owner_telegram_id;

  if (!telegramId) {
    logger.warn(`No Telegram ID found for reminder ${reminder.id} (customer: ${reminder.customer_name})`);
    await markReminderFailed(reminder.id, 'No Telegram ID available for customer or owner');
    return;
  }

  await sendTelegramReminder(telegramId, reminder.message, reminder.id);
  await markReminderSent(reminder.id);

  logger.info(`Telegram reminder ${reminder.id} sent to ${telegramId} for customer ${reminder.customer_name}`);
}

/**
 * Process an SMS reminder via Eskiz.uz
 */
async function processSmsReminder(reminder: any): Promise<void> {
  const phone = reminder.customer_phone;

  if (!phone) {
    logger.warn(`No phone number for reminder ${reminder.id} (customer: ${reminder.customer_name})`);
    await markReminderFailed(reminder.id, 'Mijozning telefon raqami yo\'q');
    return;
  }

  const result = await sendSMS(phone, reminder.message);

  if (result.success) {
    await markReminderSent(reminder.id);
    logger.info(`SMS reminder ${reminder.id} sent to ${phone} for customer ${reminder.customer_name}`);
  } else {
    await markReminderFailed(reminder.id, 'SMS yuborishda xatolik');
  }
}

/**
 * Process a WhatsApp reminder via WhatsApp Cloud API
 */
async function processWhatsAppReminder(reminder: any): Promise<void> {
  const phone = reminder.customer_phone;

  if (!phone) {
    logger.warn(`No phone number for reminder ${reminder.id} (customer: ${reminder.customer_name})`);
    await markReminderFailed(reminder.id, 'Mijozning telefon raqami yo\'q');
    return;
  }

  const templateName = env.WHATSAPP_TEMPLATE_REMINDER;
  if (!templateName) {
    await markReminderFailed(reminder.id, 'WhatsApp template sozlanmagan (WHATSAPP_TEMPLATE_REMINDER)');
    return;
  }

  const result = await sendWhatsAppTemplate(phone, templateName, [reminder.customer_name, reminder.message]);

  if (result.success) {
    await markReminderSent(reminder.id);
    logger.info(`WhatsApp reminder ${reminder.id} sent to ${phone} for customer ${reminder.customer_name}`);
  } else {
    await markReminderFailed(reminder.id, `WhatsApp yuborishda xatolik: ${result.error}`);
  }
}

/**
 * Mark a reminder as sent
 */
async function markReminderSent(reminderId: string): Promise<void> {
  await query(
    "UPDATE reminders SET status = 'sent', sent_at = NOW() WHERE id = $1",
    [reminderId]
  );
}

/**
 * Mark a reminder as failed
 */
async function markReminderFailed(reminderId: string, reason: string): Promise<void> {
  await query(
    "UPDATE reminders SET status = 'failed' WHERE id = $1",
    [reminderId]
  );
  logger.error(`Reminder ${reminderId} failed: ${reason}`);
}

/**
 * Auto-generate AI reminders for debts overdue > 7 days with no pending reminder
 */
async function generateAutoReminders(): Promise<void> {
  logger.info('Running auto-reminder generation for overdue debts...');

  // Find debts overdue > 7 days that have no pending reminder
  const overdueDebts = await query(
    `SELECT t.id as debt_id, t.owner_id, t.customer_id, t.amount, t.due_date, t.created_at,
            c.name as customer_name, c.phone as customer_phone,
            p.language as owner_language, p.currency as owner_currency,
            EXTRACT(DAY FROM NOW() - COALESCE(t.due_date, t.created_at))::int as days_overdue
     FROM transactions t
     JOIN customers c ON c.id = t.customer_id AND c.deleted_at IS NULL
     JOIN profiles p ON p.id = t.owner_id
     WHERE t.type = 'debt'
       AND COALESCE(t.due_date, t.created_at) < NOW() - INTERVAL '7 days'
       AND NOT EXISTS (
         SELECT 1 FROM reminders r
         WHERE r.debt_id = t.id AND r.status = 'pending'
       )
       AND NOT EXISTS (
         SELECT 1 FROM reminders r
         WHERE r.debt_id = t.id AND r.status = 'sent'
           AND r.sent_at > NOW() - INTERVAL '3 days'
       )
     ORDER BY days_overdue DESC
     LIMIT 20`
  );

  if (overdueDebts.rows.length === 0) {
    logger.info('No overdue debts requiring auto-reminders');
    return;
  }

  logger.info(`Generating auto-reminders for ${overdueDebts.rows.length} overdue debts`);

  for (const debt of overdueDebts.rows) {
    try {
      const tone = getRecommendedTone(debt.days_overdue);
      const language = debt.owner_language || 'uz';

      const message = generateReminderPrompt({
        customer_name: debt.customer_name,
        amount: parseFloat(debt.amount),
        tone,
        language,
        days_overdue: debt.days_overdue,
        currency: debt.owner_currency || 'UZS',
      });

      // Create a pending reminder scheduled for now
      await query(
        `INSERT INTO reminders (owner_id, debt_id, customer_id, channel, message, scheduled_time)
         VALUES ($1, $2, $3, 'telegram', $4, NOW())`,
        [debt.owner_id, debt.debt_id, debt.customer_id, message]
      );

      logger.info(
        `Auto-reminder created for ${debt.customer_name} (${debt.days_overdue} days overdue, tone: ${tone})`
      );
    } catch (error: any) {
      logger.error(
        `Failed to generate auto-reminder for debt ${debt.debt_id}: ${error.message}`
      );
    }
  }
}
