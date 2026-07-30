import { z } from 'zod';

export const chatMessageSchema = z.object({
  message: z.string().min(1, 'Xabar bo\'sh bo\'lmasligi kerak'),
});

export const reminderTextSchema = z.object({
  customer_name: z.string().min(1),
  amount: z.number().positive(),
  tone: z.enum(['formal', 'friendly', 'urgent']),
  language: z.string().default('uz'),
});

export const batchConfirmSchema = z.object({
  entries: z.array(z.object({
    customer_name: z.string(),
    customer_id: z.string().uuid().optional(),
    amount: z.number().positive(),
    type: z.enum(['debt', 'payment']),
    description: z.string().optional(),
  })).min(1, 'Kamida bitta yozuv bo\'lishi kerak'),
});
