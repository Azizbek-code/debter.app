import { Request, Response, NextFunction } from 'express';
import { DebtsService } from './debts.service';
import { incrementUsage } from '../subscription/subscription.service';
import { notifyDebtorOnTransaction } from '../../utils/debtorNotify';
import * as api from '../../utils/apiResponse';

const debtsService = new DebtsService();

export class DebtsController {
  async list(req: Request, res: Response, next: NextFunction) {
    try {
      const customer_id = req.query.customer_id as string | undefined;
      const status = req.query.status as string | undefined;
      const page = parseInt(req.query.page as string) || 1;
      const limit = parseInt(req.query.limit as string) || 20;
      const result = await debtsService.list(req.user!.userId, { customer_id, status, page, limit });
      api.success(res, { data: result.debts, meta: { total: result.total, page: result.page, limit: result.limit } });
    } catch (error) {
      next(error);
    }
  }

  async getById(req: Request, res: Response, next: NextFunction) {
    try {
      const debt = await debtsService.getById(req.user!.userId, req.params.id as string);
      api.success(res, { data: debt });
    } catch (error) {
      next(error);
    }
  }

  async create(req: Request, res: Response, next: NextFunction) {
    try {
      const debt = await debtsService.create(req.user!.userId, req.body);
      await incrementUsage(req.user!.userId, 'transactions_count');

      notifyDebtorOnTransaction({
        ownerId: req.user!.userId,
        customerId: req.body.customer_id,
        amount: req.body.amount,
        type: 'debt',
        description: req.body.description,
      });

      api.created(res, { message: 'Qarz yaratildi', data: debt });
    } catch (error) {
      next(error);
    }
  }

  async quickCreate(req: Request, res: Response, next: NextFunction) {
    try {
      const debt = await debtsService.quickCreate(req.user!.userId, req.body);
      await incrementUsage(req.user!.userId, 'transactions_count');
      if (debt.customer_created) {
        await incrementUsage(req.user!.userId, 'customers_count');
      }

      notifyDebtorOnTransaction({
        ownerId: req.user!.userId,
        customerId: debt.customer_id,
        amount: debt.amount,
        type: 'debt',
        description: debt.description,
      });

      api.created(res, { message: 'Qarz yaratildi', data: debt });
    } catch (error) {
      next(error);
    }
  }

  async addPaymentForCustomer(req: Request, res: Response, next: NextFunction) {
    try {
      const payment = await debtsService.addPaymentForCustomer(req.user!.userId, req.body);
      await incrementUsage(req.user!.userId, 'transactions_count');

      notifyDebtorOnTransaction({
        ownerId: req.user!.userId,
        customerId: req.body.customer_id,
        amount: req.body.amount,
        type: 'payment',
        description: req.body.description,
      });

      api.created(res, { message: 'To\'lov qo\'shildi', data: payment });
    } catch (error) {
      next(error);
    }
  }

  async addPayment(req: Request, res: Response, next: NextFunction) {
    try {
      const payment = await debtsService.addPayment(req.user!.userId, req.params.id as string, req.body);
      await incrementUsage(req.user!.userId, 'transactions_count');
      api.created(res, { message: 'To\'lov qo\'shildi', data: payment });
    } catch (error) {
      next(error);
    }
  }

  async delete(req: Request, res: Response, next: NextFunction) {
    try {
      await debtsService.delete(req.user!.userId, req.params.id as string);
      api.success(res, { message: 'Qarz o\'chirildi' });
    } catch (error) {
      next(error);
    }
  }
}
