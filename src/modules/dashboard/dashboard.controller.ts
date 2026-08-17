import { Request, Response, NextFunction } from 'express';
import { DashboardService } from './dashboard.service';
import { AIService } from '../ai/ai.service';
import * as api from '../../utils/apiResponse';

const dashboardService = new DashboardService();
const aiService = new AIService();

export class DashboardController {
  async getTmaDashboard(req: Request, res: Response, next: NextFunction) {
    try {
      const stats = await dashboardService.getTmaDashboard(req.user!.userId);
      api.success(res, { data: stats });
    } catch (error) {
      next(error);
    }
  }

  async getStats(req: Request, res: Response, next: NextFunction) {
    try {
      const stats = await dashboardService.getStats(req.user!.userId);
      api.success(res, { data: stats });
    } catch (error) {
      next(error);
    }
  }

  async getDailyPayments(req: Request, res: Response, next: NextFunction) {
    try {
      const days = parseInt(req.query.days as string) || 30;
      const data = await dashboardService.getDailyPayments(req.user!.userId, days);
      api.success(res, { data });
    } catch (error) {
      next(error);
    }
  }

  async getRecentActivity(req: Request, res: Response, next: NextFunction) {
    try {
      const limit = parseInt(req.query.limit as string) || 10;
      const data = await dashboardService.getRecentActivity(req.user!.userId, limit);
      api.success(res, { data });
    } catch (error) {
      next(error);
    }
  }

  async getTopDebtors(req: Request, res: Response, next: NextFunction) {
    try {
      const limit = parseInt(req.query.limit as string) || 5;
      const data = await dashboardService.getTopDebtors(req.user!.userId, limit);
      api.success(res, { data });
    } catch (error) {
      next(error);
    }
  }

  async getAIInsight(req: Request, res: Response, next: NextFunction) {
    try {
      const insight = await aiService.generateFinancialInsight(req.user!.userId);
      api.success(res, { data: { insight } });
    } catch (error) {
      next(error);
    }
  }
}
