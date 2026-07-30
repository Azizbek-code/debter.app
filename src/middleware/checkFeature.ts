import { Request, Response, NextFunction } from 'express';
import { getUserLimits } from '../modules/subscription/subscription.service';
import { forbidden } from '../utils/apiResponse';

export function requireFeature(feature: string) {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const limits = await getUserLimits(req.user!.userId);
      if (limits.features.includes(feature)) {
        next();
      } else {
        forbidden(res, `Bu funksiya sizning obuna rejangizda mavjud emas. "${feature}" uchun obunani yangilang.`);
      }
    } catch {
      forbidden(res, 'Funksiya tekshirib bo\'lmadi. Keyinroq urinib ko\'ring.');
    }
  };
}
