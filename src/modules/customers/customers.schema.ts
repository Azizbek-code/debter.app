import { z } from 'zod';

export const createCustomerSchema = z.object({
  name: z.string().min(2, 'Ism kamida 2 ta belgi bo\'lishi kerak'),
  email: z.string().email().optional().or(z.literal('')),
  phone: z.string().optional(),
  business_info: z.string().optional(),
  notes: z.string().optional(),
});

export const updateCustomerSchema = z.object({
  name: z.string().min(2).optional(),
  email: z.string().email().optional().or(z.literal('')),
  phone: z.string().optional(),
  business_info: z.string().optional(),
  notes: z.string().optional(),
});

export const customerQuerySchema = z.object({
  search: z.string().optional(),
  page: z.string().default('1'),
  limit: z.string().default('20'),
});
