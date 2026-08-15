import { Request, Response, NextFunction } from 'express';
import { forbidden } from '../utils/apiResponse';

export type Role = 'shop_owner' | 'admin' | 'cashier' | 'manager';

export function requireRoles(...roles: Role[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.user || !roles.includes(req.user.role as Role)) {
      forbidden(res, 'Bu amal uchun ruxsat yo\'q');
      return;
    }
    next();
  };
}
