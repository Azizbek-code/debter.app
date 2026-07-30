import { Request, Response, NextFunction } from 'express';
import { TmaService } from './tma.service';
import * as api from '../../utils/apiResponse';

const tmaService = new TmaService();

export class TmaController {
  async init(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await tmaService.initSession(req.user!.userId);
      api.success(res, { message: 'Sessiya muvaffaqiyatli boshlandi', data: result });
    } catch (error) {
      next(error);
    }
  }

  async sync(req: Request, res: Response, next: NextFunction) {
    try {
      const { transactions } = req.body;
      const result = await tmaService.syncOfflineData(req.user!.userId, transactions);
      api.success(res, { message: 'Sinxronizatsiya muvaffaqiyatli', data: result });
    } catch (error) {
      next(error);
    }
  }
}
