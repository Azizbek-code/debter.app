import { z } from 'zod';

export const updateSettingsSchema = z.object({
  full_name: z.string().min(2).optional(),
  phone: z.string().optional(),
  business_name: z.string().optional(),
  tax_number: z.string().optional(),
  language: z.string().optional(),
  currency: z.string().optional(),
  theme: z.enum(['light', 'dark', 'system']).optional(),
});
