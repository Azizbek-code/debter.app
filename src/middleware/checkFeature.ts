import { Request, Response, NextFunction } from 'express';
import { getUserLimits } from '../modules/subscription/subscription.service';
import { error } from '../utils/apiResponse';

export function requireFeature(feature: string) {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const limits = await getUserLimits(req.user!.userId);
      if (limits.features.includes(feature)) {
        next();
      } else {
        error(res, `Bu funksiya sizning obuna rejangizda mavjud emas. "${feature}" uchun obunani yangilang.`, 403, { subscription: limits });
      }
    } catch {
      error(res, 'Funksiya tekshirib bo\'lmadi. Keyinroq urinib ko\'ring.', 403);
    }
  };
}
