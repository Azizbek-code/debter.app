import { Router } from 'express';
import { authenticate } from '../../middleware/auth';
import * as controller from './export.controller';

const router = Router();
router.use(authenticate);

router.get('/transactions', controller.exportTransactions);
router.get('/customers', controller.exportCustomers);

export default router;
