import { z } from 'zod';

export const createContractSchema = z.object({
  body: z.object({
    customer_id: z.string().uuid(),
    type: z.enum(['nasiya', 'murobaha']),
    product_name: z.string().min(1).max(500),
    product_description: z.string().optional(),
    original_price: z.number().positive(),
    markup_percent: z.number().min(0).max(100).optional(),
    down_payment: z.number().min(0).optional(),
    installment_count: z.number().int().min(1).max(60),
    payment_day: z.number().int().min(1).max(28).optional(),
    start_date: z.string(),
    contract_number: z.string().optional(),
    notes: z.string().optional(),
    guarantor_name: z.string().optional(),
    guarantor_phone: z.string().optional(),
    guarantor_id_number: z.string().optional(),
    customer_passport: z.string().optional(),
    customer_address: z.string().optional(),
  }),
});

export const recordPaymentSchema = z.object({
  body: z.object({
    amount: z.number().positive(),
    notes: z.string().optional(),
  }),
});

export const createTemplateSchema = z.object({
  body: z.object({
    name: z.string().min(1).max(255),
    type: z.enum(['nasiya', 'murobaha']),
    default_installment_count: z.number().int().min(1).max(60).optional(),
    default_markup_percent: z.number().min(0).max(100).optional(),
    template_text: z.string().optional(),
  }),
});
