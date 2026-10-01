import { z } from 'zod';

const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Sana YYYY-MM-DD formatida bo\'lishi kerak');

export const createCashEntrySchema = z.object({
  type: z.enum(['income', 'expense']),
  amount: z.number().positive('Summa musbat bo\'lishi kerak'),
  category: z.string().trim().max(100).optional(),
  description: z.string().trim().max(1000).optional(),
  occurred_on: dateSchema.optional(),
});

export const cashEntryQuerySchema = z.object({
  type: z.enum(['income', 'expense']).optional(),
  from: dateSchema.optional(),
  to: dateSchema.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export const cashSummaryQuerySchema = z.object({
  from: dateSchema.optional(),
  to: dateSchema.optional(),
});

export const cashEntryParamsSchema = z.object({
  id: z.string().uuid(),
});