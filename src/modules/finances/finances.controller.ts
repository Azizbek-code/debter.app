import { Request, Response, NextFunction } from 'express';
import { FinancesService } from './finances.service';
import * as api from '../../utils/apiResponse';

const financesService = new FinancesService();

export class FinancesController {
  async create(req: Request, res: Response, next: NextFunction) {
    try {
      const entry = await financesService.create(req.user!.userId, req.body);
      api.created(res, { message: req.body.type === 'income' ? 'Kirim qo\'shildi' : 'Chiqim qo\'shildi', data: entry });
    } catch (error) {
      next(error);
    }
  }

  async list(req: Request, res: Response, next: NextFunction) {
    try {
      const entries = await financesService.list(req.user!.userId, req.query as any);
      api.success(res, { data: entries });
    } catch (error) {
      next(error);
    }
  }

  async summary(req: Request, res: Response, next: NextFunction) {
    try {
      const summary = await financesService.summary(req.user!.userId, req.query as { from?: string; to?: string });
      api.success(res, { data: summary });
    } catch (error) {
      next(error);
    }
  }

  async delete(req: Request, res: Response, next: NextFunction) {
    try {
      const deleted = await financesService.delete(req.user!.userId, req.params.id as string);
      if (!deleted) return api.notFound(res, 'Kirim yoki chiqim yozuvi topilmadi');
      api.success(res, { message: 'Moliyaviy yozuv o\'chirildi' });
    } catch (error) {
      next(error);
    }
  }
}