import { Request, Response, NextFunction } from 'express';
import { AdminService } from './admin.service';
import { AIService } from '../ai/ai.service';
import * as api from '../../utils/apiResponse';

const adminService = new AdminService();
const aiService = new AIService();

export class AdminController {
  async getPlatformStats(req: Request, res: Response, next: NextFunction) {
    try {
      const stats = await adminService.getPlatformStats();
      api.success(res, { data: stats });
    } catch (error) {
      next(error);
    }
  }

  async getDailyStats(req: Request, res: Response, next: NextFunction) {
    try {
      const days = parseInt(req.query.days as string) || 30;
      const data = await adminService.getDailyStats(days);
      api.success(res, { data });
    } catch (error) {
      next(error);
    }
  }

  async getRecentActivity(req: Request, res: Response, next: NextFunction) {
    try {
      const limit = parseInt(req.query.limit as string) || 20;
      const data = await adminService.getRecentActivity(limit);
      api.success(res, { data });
    } catch (error) {
      next(error);
    }
  }

  async getUsers(req: Request, res: Response, next: NextFunction) {
    try {
      const { search, role, page, limit } = req.query as any;
      const result = await adminService.getUsers({
        search,
        role,
        page: parseInt(page) || 1,
        limit: parseInt(limit) || 20,
      });
      api.success(res, { data: result.users, meta: { total: result.total, page: result.page, limit: result.limit } });
    } catch (error) {
      next(error);
    }
  }

  async getUserDetail(req: Request, res: Response, next: NextFunction) {
    try {
      const user = await adminService.getUserDetail(req.params.id as string);
      api.success(res, { data: user });
    } catch (error) {
      next(error);
    }
  }

  async updateUserRole(req: Request, res: Response, next: NextFunction) {
    try {
      const isSelf = req.params.id === req.user!.userId;
      if (isSelf && req.body.role !== 'admin') {
        api.forbidden(res, 'O\'z rolingizni o\'zgartira olmaysiz');
        return;
      }
      const user = await adminService.updateUserRole(req.params.id as string, req.body.role);
      api.success(res, { message: 'Foydalanuvchi roli yangilandi', data: user });
    } catch (error) {
      next(error);
    }
  }

  async blockUser(req: Request, res: Response, next: NextFunction) {
    try {
      if (req.params.id === req.user!.userId) {
        api.forbidden(res, 'O\'zingizni bloklay olmaysiz');
        return;
      }
      const user = await adminService.blockUser(req.params.id as string);
      api.success(res, { message: 'Foydalanuvchi bloklandi', data: user });
    } catch (error) {
      next(error);
    }
  }

  async unblockUser(req: Request, res: Response, next: NextFunction) {
    try {
      const user = await adminService.unblockUser(req.params.id as string);
      api.success(res, { message: 'Foydalanuvchi blokdan chiqarildi', data: user });
    } catch (error) {
      next(error);
    }
  }

  async getAllCustomers(req: Request, res: Response, next: NextFunction) {
    try {
      const { search, page, limit } = req.query as any;
      const result = await adminService.getAllCustomers({
        search,
        page: parseInt(page) || 1,
        limit: parseInt(limit) || 20,
      });
      api.success(res, { data: result.customers, meta: { total: result.total, page: result.page, limit: result.limit } });
    } catch (error) {
      next(error);
    }
  }

  async getAllTransactions(req: Request, res: Response, next: NextFunction) {
    try {
      const { type, page, limit } = req.query as any;
      const result = await adminService.getAllTransactions({
        type,
        page: parseInt(page) || 1,
        limit: parseInt(limit) || 20,
      });
      api.success(res, { data: result.transactions, meta: { total: result.total, page: result.page, limit: result.limit } });
    } catch (error) {
      next(error);
    }
  }

  async deleteTransaction(req: Request, res: Response, next: NextFunction) {
    try {
      await adminService.deleteTransaction(req.params.id as string);
      api.success(res, { message: 'Tranzaksiya o\'chirildi' });
    } catch (error) {
      next(error);
    }
  }

  async getAIUsageStats(req: Request, res: Response, next: NextFunction) {
    try {
      const { service, page, limit } = req.query as any;
      const data = await adminService.getAIUsageStats({
        service,
        page: parseInt(page) || 1,
        limit: parseInt(limit) || 20,
      });
      api.success(res, { data });
    } catch (error) {
      next(error);
    }
  }

  async getScanLogs(req: Request, res: Response, next: NextFunction) {
    try {
      const { page, limit } = req.query as any;
      const result = await adminService.getScanLogs(parseInt(page) || 1, parseInt(limit) || 20);
      api.success(res, { data: result.logs, meta: { total: result.total, page: result.page, limit: result.limit } });
    } catch (error) {
      next(error);
    }
  }

  async getSystemHealth(req: Request, res: Response, next: NextFunction) {
    try {
      const health = await adminService.getSystemHealth();
      api.success(res, { data: health });
    } catch (error) {
      next(error);
    }
  }

  async getSubscriptionStats(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await adminService.getSubscriptionStats();
      api.success(res, { data });
    } catch (error) {
      next(error);
    }
  }

  async getDebtorPortalStats(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await adminService.getDebtorPortalStats();
      api.success(res, { data });
    } catch (error) {
      next(error);
    }
  }

  async getAllPayments(req: Request, res: Response, next: NextFunction) {
    try {
      const { status, provider, page, limit } = req.query as any;
      const result = await adminService.getAllPayments({
        status,
        provider,
        page: parseInt(page) || 1,
        limit: parseInt(limit) || 20,
      });
      api.success(res, { data: result.payments, meta: { total: result.total, page: result.page, limit: result.limit } });
    } catch (error) {
      next(error);
    }
  }

  async getInstallmentStats(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await adminService.getInstallmentStats();
      api.success(res, { data });
    } catch (error) {
      next(error);
    }
  }

  async getAllInstallments(req: Request, res: Response, next: NextFunction) {
    try {
      const { status, type, page, limit } = req.query as any;
      const result = await adminService.getAllInstallments({
        status,
        type,
        page: parseInt(page) || 1,
        limit: parseInt(limit) || 20,
      });
      api.success(res, { data: result.contracts, meta: { total: result.total, page: result.page, limit: result.limit } });
    } catch (error) {
      next(error);
    }
  }

  async getAIInsights(req: Request, res: Response, next: NextFunction) {
    try {
      const { user_id } = req.query as { user_id?: string };
      if (user_id) {
        const insights = await aiService.getCustomerInsights(user_id);
        api.success(res, { data: insights });
      } else {
        const allInsights = await adminService.getPlatformInsights();
        api.success(res, { data: allInsights });
      }
    } catch (error) {
      next(error);
    }
  }

  async getReputationStats(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await adminService.getReputationStats();
      api.success(res, { data });
    } catch (error) {
      next(error);
    }
  }

  async changeUserPlan(req: Request, res: Response, next: NextFunction) {
    try {
      const { plan_name, billing_period, amount } = req.body;
      const data = await adminService.changeUserPlan(
        req.params.id as string,
        plan_name,
        billing_period || 'monthly',
        amount
      );
      api.success(res, { message: 'Tarif muvaffaqiyatli o\'zgartirildi', data });
    } catch (error) {
      next(error);
    }
  }
}
