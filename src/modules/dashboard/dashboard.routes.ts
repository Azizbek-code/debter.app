import { Router } from 'express';
import { DashboardController } from './dashboard.controller';
import { authenticate } from '../../middleware/auth';
import { aiLimiter } from '../../middleware/rateLimiter';

const router = Router();
const controller = new DashboardController();

router.use(authenticate);

router.get('/', controller.getTmaDashboard);
router.get('/stats', controller.getStats);
router.get('/daily-payments', controller.getDailyPayments);
router.get('/recent-activity', controller.getRecentActivity);
router.get('/debtors', controller.getTopDebtors);
router.get('/ai-insight', aiLimiter, controller.getAIInsight);

export default router;
