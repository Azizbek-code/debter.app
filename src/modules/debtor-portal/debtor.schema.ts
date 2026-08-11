import { z } from 'zod';

export const generateTokenSchema = z.object({
  params: z.object({
    customerId: z.string().uuid(),
  }),
  body: z.object({
    phone: z.string().optional(),
  }),
});

export const inviteSchema = z.object({
  body: z.object({
    customer_id: z.string().uuid(),
  }),
});

export const receiptParamsSchema = z.object({
  params: z.object({
    customerId: z.string().uuid(),
  }),
});

export const paymentRequestSchema = z.object({
  body: z.object({
    amount: z.number().positive(),
    proof_url: z.string().url().optional(),
    note: z.string().max(500).optional(),
  }),
});

export const disputeSchema = z.object({
  body: z.object({
    transaction_id: z.string().uuid().nullable().optional(),
    reason: z.string().min(10).max(1000),
  }),
});

export const reviewPaymentSchema = z.object({
  params: z.object({
    requestId: z.string().uuid(),
  }),
  body: z.object({
    action: z.enum(['approved', 'rejected']),
  }),
});

export const resolveDisputeSchema = z.object({
  params: z.object({
    disputeId: z.string().uuid(),
  }),
  body: z.object({
    action: z.enum(['resolved', 'rejected']),
    resolution: z.string().max(1000).optional(),
  }),
});
