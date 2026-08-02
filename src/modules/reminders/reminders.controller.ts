import { Request, Response, NextFunction } from 'express';
import { RemindersService } from './reminders.service';
import * as api from '../../utils/apiResponse';

const remindersService = new RemindersService();

export class RemindersController {
  async quickSend(req: Request, res: Response, next: NextFunction) {
    try {
      const { customer_id, message } = req.body;
      if (!customer_id) {
        return api.error(res, 'customer_id majburiy', 400);
      }
      const result = await remindersService.quickSend(req.user!.userId, customer_id, message);
      api.success(res, { message: 'Eslatma yuborildi', data: result });
    } catch (error) {
      next(error);
    }
  }

  async list(req: Request, res: Response, next: NextFunction) {
    try {
      const status = req.query.status as string | undefined;
      const customer_id = req.query.customer_id as string | undefined;
      const page = parseInt(req.query.page as string) || 1;
      const limit = parseInt(req.query.limit as string) || 20;
      const result = await remindersService.list(req.user!.userId, { status, customer_id, page, limit });
      api.success(res, { data: result.reminders, meta: { total: result.total, page: result.page, limit: result.limit } });
    } catch (error) {
      next(error);
    }
  }

  async create(req: Request, res: Response, next: NextFunction) {
    try {
      const reminder = await remindersService.create(req.user!.userId, req.body);
      api.created(res, { message: 'Eslatma rejalashtirildi', data: reminder });
    } catch (error) {
      next(error);
    }
  }

  async send(req: Request, res: Response, next: NextFunction) {
    try {
      const reminder = await remindersService.send(req.user!.userId, req.params.id as string);
      api.success(res, { message: 'Eslatma yuborildi', data: reminder });
    } catch (error) {
      next(error);
    }
  }

  async cancel(req: Request, res: Response, next: NextFunction) {
    try {
      const reminder = await remindersService.cancel(req.user!.userId, req.params.id as string);
      api.success(res, { message: 'Eslatma bekor qilindi', data: reminder });
    } catch (error) {
      next(error);
    }
  }

  async delete(req: Request, res: Response, next: NextFunction) {
    try {
      await remindersService.delete(req.user!.userId, req.params.id as string);
      api.success(res, { message: 'Eslatma o\'chirildi' });
    } catch (error) {
      next(error);
    }
  }
}
