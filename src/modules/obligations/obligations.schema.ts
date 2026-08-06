import { z } from 'zod';

export const createObligationSchema = z.object({
  name: z.string().min(1, "Nomi bo'sh bo'lmasligi kerak").max(255),
  amount: z.number().positive("Summa musbat bo'lishi kerak"),
  category: z.string().max(100).optional(),
  due_day: z.number().int().min(1).max(28).optional(),
});

export const updateObligationSchema = createObligationSchema.partial();
