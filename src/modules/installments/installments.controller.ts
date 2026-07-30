import { Request, Response, NextFunction } from 'express';
import { InstallmentsService } from './installments.service';
import * as api from '../../utils/apiResponse';

const service = new InstallmentsService();

export class InstallmentsController {
  async createContract(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await service.createContract(req.user!.userId, req.body);
      api.created(res, { message: 'Shartnoma yaratildi', data: result });
    } catch (error) {
      next(error);
    }
  }

  async listContracts(req: Request, res: Response, next: NextFunction) {
    try {
      const { status, type, customer_id, page, limit } = req.query;
      const result = await service.listContracts(req.user!.userId, {
        status: status as string,
        type: type as string,
        customer_id: customer_id as string,
        page: page ? parseInt(page as string) : undefined,
        limit: limit ? parseInt(limit as string) : undefined,
      });
      api.success(res, { data: result.contracts, meta: { total: result.total, page: result.page, limit: result.limit } });
    } catch (error) {
      next(error);
    }
  }

  async getContract(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await service.getContract(req.user!.userId, req.params.id as string);
      api.success(res, { data: result });
    } catch (error) {
      next(error);
    }
  }

  async recordPayment(req: Request, res: Response, next: NextFunction) {
    try {
      const { amount, notes } = req.body;
      const result = await service.recordPayment(req.user!.userId, req.params.paymentId as string, amount, notes);
      api.success(res, { message: 'To\'lov qayd etildi', data: result });
    } catch (error) {
      next(error);
    }
  }

  async cancelContract(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await service.cancelContract(req.user!.userId, req.params.id as string);
      api.success(res, { message: 'Shartnoma bekor qilindi', data: result });
    } catch (error) {
      next(error);
    }
  }

  async getDashboard(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await service.getDashboard(req.user!.userId);
      api.success(res, { data: result });
    } catch (error) {
      next(error);
    }
  }

  async getOverdue(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await service.getOverduePayments(req.user!.userId);
      api.success(res, { data: result });
    } catch (error) {
      next(error);
    }
  }

  async generateContractText(req: Request, res: Response, next: NextFunction) {
    try {
      const text = await service.generateContractText(req.user!.userId, req.params.id as string);
      api.success(res, { data: { text } });
    } catch (error) {
      next(error);
    }
  }

  // Templates
  async createTemplate(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await service.createTemplate(req.user!.userId, req.body);
      api.created(res, { message: 'Shablon yaratildi', data: result });
    } catch (error) {
      next(error);
    }
  }

  async listTemplates(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await service.listTemplates(req.user!.userId);
      api.success(res, { data: result });
    } catch (error) {
      next(error);
    }
  }

  async deleteTemplate(req: Request, res: Response, next: NextFunction) {
    try {
      await service.deleteTemplate(req.user!.userId, req.params.id as string);
      api.success(res, { message: 'Shablon o\'chirildi' });
    } catch (error) {
      next(error);
    }
  }
}
