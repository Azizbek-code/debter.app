import { z } from 'zod';

export const updateUserRoleSchema = z.object({
  role: z.enum(['shop_owner', 'admin', 'cashier', 'manager']),
});

export const changeUserPlanSchema = z.object({
  plan_name: z.string().min(1),
  billing_period: z.enum(['monthly', 'yearly']).default('monthly'),
});

export const adminQuerySchema = z.object({
  search: z.string().optional(),
  role: z.string().optional(),
  page: z.string().default('1'),
  limit: z.string().default('20'),
});
