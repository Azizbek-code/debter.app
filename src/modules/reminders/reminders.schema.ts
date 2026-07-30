import { z } from 'zod';

export const createReminderSchema = z.object({
  debt_id: z.string().uuid().optional(),
  customer_id: z.string().uuid('Noto\'g\'ri mijoz ID'),
  channel: z.enum(['whatsapp', 'telegram', 'sms']),
  message: z.string().min(1, 'Xabar bo\'sh bo\'lmasligi kerak'),
  scheduled_time: z.string().min(1, 'Vaqt kiritilishi kerak'),
});

export const reminderQuerySchema = z.object({
  status: z.enum(['pending', 'sent', 'failed', 'cancelled', 'all']).optional(),
  customer_id: z.string().uuid().optional(),
  page: z.string().default('1'),
  limit: z.string().default('20'),
});
