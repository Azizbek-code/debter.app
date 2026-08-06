import { Request, Response, NextFunction } from 'express';
import { ObligationsService } from './obligations.service';
import * as api from '../../utils/apiResponse';

const obligationsService = new ObligationsService();

export class ObligationsController {
  async list(req: Request, res: Response, next: NextFunction) {
    try {
      const obligations = await obligationsService.list(req.user!.userId);
      api.success(res, { data: obligations });
    } catch (error) {
      next(error);
    }
  }

  async getSummary(req: Request, res: Response, next: NextFunction) {
    try {
      const summary = await obligationsService.getSummary(req.user!.userId);
      api.success(res, { data: summary });
    } catch (error) {
      next(error);
    }
  }

  async create(req: Request, res: Response, next: NextFunction) {
    try {
      const obligation = await obligationsService.create(req.user!.userId, req.body);
      api.created(res, { message: 'Majburiyat qo\'shildi', data: obligation });
    } catch (error) {
      next(error);
    }
  }

  async update(req: Request, res: Response, next: NextFunction) {
    try {
      const obligation = await obligationsService.update(req.user!.userId, req.params.id as string, req.body);
      api.success(res, { message: 'Majburiyat yangilandi', data: obligation });
    } catch (error) {
      next(error);
    }
  }

  async toggleActive(req: Request, res: Response, next: NextFunction) {
    try {
      const obligation = await obligationsService.toggleActive(req.user!.userId, req.params.id as string);
      api.success(res, { data: obligation });
    } catch (error) {
      next(error);
    }
  }

  async delete(req: Request, res: Response, next: NextFunction) {
    try {
      await obligationsService.delete(req.user!.userId, req.params.id as string);
      api.success(res, { message: 'Majburiyat o\'chirildi' });
    } catch (error) {
      next(error);
    }
  }

  async pay(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await obligationsService.markPaid(req.user!.userId, req.params.id as string);
      api.success(res, { data: result });
    } catch (error) {
      next(error);
    }
  }

  async unpay(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await obligationsService.markUnpaid(req.user!.userId, req.params.id as string);
      api.success(res, { data: result });
    } catch (error) {
      next(error);
    }
  }
}
