import { Router } from 'express';
import { authenticate } from '../../middleware/auth';
import { requireRoles } from '../../middleware/roleGuard';
import * as controller from './export.controller';

const router = Router();
router.use(authenticate);
router.use(requireRoles('shop_owner', 'manager', 'admin'));

router.get('/transactions', controller.exportTransactions);
router.get('/customers', controller.exportCustomers);

export default router;
