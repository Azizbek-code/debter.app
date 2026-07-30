import { z } from 'zod';

export const storeKeysSchema = z.object({
  public_key_jwk: z.record(z.any()).refine(
    (val) => val.kty,
    { message: 'Noto\'g\'ri JWK formati' }
  ),
  encrypted_private_key: z.string().min(1, 'Shifrlangan maxfiy kalit bo\'sh bo\'lmasligi kerak'),
  key_version: z.number().int().positive().optional(),
});

export const recoverKeysSchema = z.object({});

export const encryptedTransactionSchema = z.object({
  customer_id: z.string().uuid(),
  encrypted_blob: z.string().min(1, 'Shifrlangan ma\'lumot bo\'sh bo\'lmasligi kerak'),
  iv: z.string().min(1, 'IV bo\'sh bo\'lmasligi kerak'),
  type: z.enum(['debt', 'payment']),
  amount: z.number().positive(),
  due_date: z.string().optional(),
});
