import { z } from 'zod';

export const createDebtSchema = z.object({
  customer_id: z.string().uuid('Noto\'g\'ri mijoz ID'),
  amount: z.number().positive('Summa musbat bo\'lishi kerak'),
  description: z.string().optional(),
  due_date: z.string().optional(),
  source: z.string().default('manual'),
});

export const addPaymentSchema = z.object({
  amount: z.number().positive('Summa musbat bo\'lishi kerak'),
  description: z.string().optional(),
});

export const quickCreateDebtSchema = z.object({
  customer_name: z.string().min(2, 'Mijoz nomi kamida 2 belgi'),
  amount: z.number().positive('Summa musbat bo\'lishi kerak'),
  description: z.string().optional(),
  due_date: z.string().optional(),
  phone: z.string().optional(),
  source: z.string().default('manual'),
});

export const debtQuerySchema = z.object({
  customer_id: z.string().uuid().optional(),
  status: z.enum(['active', 'paid', 'overdue', 'upcoming', 'all']).optional(),
  page: z.string().default('1'),
  limit: z.string().default('20'),
});
