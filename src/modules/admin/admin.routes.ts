import { Router } from 'express';
import { AdminController } from './admin.controller';
import { authenticate } from '../../middleware/auth';
import { adminOnly } from '../../middleware/adminOnly';
import { validate } from '../../middleware/validate';
import { updateUserRoleSchema, changeUserPlanSchema } from './admin.schema';

const router = Router();
const controller = new AdminController();

router.use(authenticate);
router.use(adminOnly);

// Platform stats
router.get('/stats', controller.getPlatformStats);
router.get('/daily-stats', controller.getDailyStats);
router.get('/recent-activity', controller.getRecentActivity);

// Users management
router.get('/users', controller.getUsers);
router.get('/users/:id', controller.getUserDetail);
router.put('/users/:id/role', validate(updateUserRoleSchema), controller.updateUserRole);
router.post('/users/:id/block', controller.blockUser);
router.post('/users/:id/unblock', controller.unblockUser);
router.post('/users/:id/change-plan', validate(changeUserPlanSchema), controller.changeUserPlan);

// All customers (platform-wide)
router.get('/customers', controller.getAllCustomers);

// All transactions (platform-wide)
router.get('/transactions', controller.getAllTransactions);
router.delete('/transactions/:id', controller.deleteTransaction);

// AI usage
router.get('/ai-usage', controller.getAIUsageStats);
router.get('/scan-logs', controller.getScanLogs);

// Subscriptions
router.get('/subscriptions', controller.getSubscriptionStats);
router.get('/payments', controller.getAllPayments);

// Debtor Portal
router.get('/debtor-portal', controller.getDebtorPortalStats);

// Installments
router.get('/installments/stats', controller.getInstallmentStats);
router.get('/installments', controller.getAllInstallments);

// AI Insights
router.get('/ai-insights', controller.getAIInsights);

// Reputation
router.get('/reputation-stats', controller.getReputationStats);

// System
router.get('/system-health', controller.getSystemHealth);

export default router;
