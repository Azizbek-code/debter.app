import { z } from 'zod';

export const subscribeSchema = z.object({
  body: z.object({
    plan_id: z.string().uuid(),
    billing_period: z.enum(['monthly', 'yearly']),
  }),
});

export const verifyPaymentSchema = z.object({
  body: z.object({
    provider: z.enum(['payme', 'click', 'uzum']),
    transaction_id: z.string().min(1),
    amount: z.number().positive(),
  }),
});
