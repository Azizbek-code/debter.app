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

export const voiceConfirmSchema = z.object({
  transcription: z.string().optional(),
  customer_id: z.string().uuid().optional(),
  new_customer_name: z.string().min(1, 'Mijoz ismi bo\'sh bo\'lmasligi kerak').optional(),
  amount: z.number().positive('Summa musbat son bo\'lishi kerak'),
  type: z.enum(['debt', 'payment']),
}).refine((data) => data.customer_id || data.new_customer_name, {
  message: 'Mijoz tanlang yoki yangi mijoz ismi kiriting',
});
