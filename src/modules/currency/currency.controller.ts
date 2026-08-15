import { Request, Response, NextFunction } from 'express';
import * as api from '../../utils/apiResponse';
import { getRates, convertCurrency, SUPPORTED_CURRENCIES } from './currency.service';

export class CurrencyController {
  async rates(_req: Request, res: Response, next: NextFunction) {
    try {
      const rates = await getRates();
      api.success(res, { data: rates });
    } catch (error) {
      next(error);
    }
  }

  async convert(req: Request, res: Response, next: NextFunction) {
    try {
      const amount = parseFloat(req.query.amount as string);
      const from = (req.query.from as string || '').toUpperCase();
      const to = (req.query.to as string || '').toUpperCase();

      if (!Number.isFinite(amount) || amount < 0) {
        return api.error(res, 'amount musbat son bo\'lishi kerak', 400);
      }
      if (!SUPPORTED_CURRENCIES.includes(from as any)) {
        return api.error(res, `from qo'llab-quvvatlanmaydi: ${from}`, 400);
      }
      if (!SUPPORTED_CURRENCIES.includes(to as any)) {
        return api.error(res, `to qo'llab-quvvatlanmaydi: ${to}`, 400);
      }

      const result = await convertCurrency(amount, from, to);
      api.success(res, { data: { amount, from, to, ...result } });
    } catch (error) {
      next(error);
    }
  }
}
