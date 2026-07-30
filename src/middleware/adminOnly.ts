import { Request, Response, NextFunction } from 'express';
import { forbidden } from '../utils/apiResponse';

export function adminOnly(req: Request, res: Response, next: NextFunction): void {
  if (!req.user || req.user.role !== 'admin') {
    forbidden(res, 'Faqat admin uchun ruxsat berilgan');
    return;
  }
  next();
}
