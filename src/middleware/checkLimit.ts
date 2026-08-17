import { Request, Response, NextFunction } from 'express';
import { checkLimit, getUserLimits } from '../modules/subscription/subscription.service';
import { error } from '../utils/apiResponse';

type LimitField = 'customers_count' | 'transactions_count' | 'ai_calls_count';

export function requireLimit(field: LimitField) {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const allowed = await checkLimit(req.user!.userId, field);
      if (!allowed) {
        const messages: Record<LimitField, string> = {
          customers_count: 'Mijozlar limiti tugagan. Obunani yangilang.',
          transactions_count: 'Oylik tranzaksiyalar limiti tugagan. Obunani yangilang.',
          ai_calls_count: 'AI chaqiriqlar limiti tugagan. Obunani yangilang.',
        };
        let subscription;
        try {
          subscription = await getUserLimits(req.user!.userId);
        } catch { /* ignore */ }
        return error(res, messages[field], 403, { subscription });
      }
      next();
    } catch {
      error(res, 'Limit tekshirib bo\'lmadi. Keyinroq urinib ko\'ring.', 403);
    }
  };
}
