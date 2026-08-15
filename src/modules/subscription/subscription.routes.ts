import { Router } from 'express';
import { authenticate } from '../../middleware/auth';
import { requireRoles } from '../../middleware/roleGuard';
import { validate } from '../../middleware/validate';
import { subscribeSchema, verifyPaymentSchema } from './subscription.schema';
import * as controller from './subscription.controller';

const router = Router();

// Public: list plans
router.get('/plans', controller.getPlans);

// Authenticated routes
router.use(authenticate);
router.use(requireRoles('shop_owner', 'admin'));

router.get('/me', controller.getMySubscription);
router.get('/usage', controller.getUsage);
router.get('/payments', controller.getPayments);
router.post('/subscribe', validate(subscribeSchema), controller.subscribe);
router.post('/cancel', controller.cancel);
router.post('/verify-payment', validate(verifyPaymentSchema), controller.verifyPayment);

export default router;
