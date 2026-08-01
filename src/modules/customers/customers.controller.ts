import { Request, Response, NextFunction } from 'express';
import { CustomersService } from './customers.service';
import { incrementUsage } from '../subscription/subscription.service';
import { notifyDebtorInvite } from '../../utils/debtorNotify';
import * as api from '../../utils/apiResponse';

const customersService = new CustomersService();

export class CustomersController {
  async list(req: Request, res: Response, next: NextFunction) {
    try {
      const search = req.query.search as string | undefined;
      const page = parseInt(req.query.page as string) || 1;
      const limit = parseInt(req.query.limit as string) || 20;
      const result = await customersService.list(req.user!.userId, search, page, limit);
      api.success(res, { data: result.customers, meta: { total: result.total, page: result.page, limit: result.limit } });
    } catch (error) {
      next(error);
    }
  }

  async getById(req: Request, res: Response, next: NextFunction) {
    try {
      const customer = await customersService.getById(req.user!.userId, req.params.id as string);
      api.success(res, { data: customer });
    } catch (error) {
      next(error);
    }
  }

  async create(req: Request, res: Response, next: NextFunction) {
    try {
      const customer = await customersService.create(req.user!.userId, req.body);
      await incrementUsage(req.user!.userId, 'customers_count');
      api.created(res, { message: 'Mijoz yaratildi', data: customer });
    } catch (error) {
      next(error);
    }
  }

  async update(req: Request, res: Response, next: NextFunction) {
    try {
      const customer = await customersService.update(req.user!.userId, req.params.id as string, req.body);
      api.success(res, { message: 'Mijoz yangilandi', data: customer });
    } catch (error) {
      next(error);
    }
  }

  async delete(req: Request, res: Response, next: NextFunction) {
    try {
      await customersService.delete(req.user!.userId, req.params.id as string);
      api.success(res, { message: 'Mijoz o\'chirildi' });
    } catch (error) {
      next(error);
    }
  }

  async invite(req: Request, res: Response, next: NextFunction) {
    try {
      const customerId = req.params.id as string;
      const customer = await customersService.getById(req.user!.userId, customerId);

      const result = await notifyDebtorInvite({
        ownerId: req.user!.userId,
        customerId,
        customerName: customer.name,
        customerPhone: customer.phone,
      });

      if (result.success) {
        api.success(res, {
          message: `Taklif ${result.channel} orqali yuborildi`,
          data: result,
        });
      } else {
        api.success(res, {
          message: 'Taklif yuborib bo\'lmadi. Mijozning telefon raqami yoki Telegram bog\'lanmasi yo\'q.',
          data: result,
        });
      }
    } catch (error) {
      next(error);
    }
  }
}
