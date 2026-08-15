import { Router } from 'express';
import { DebtsController } from './debts.controller';
import { authenticate } from '../../middleware/auth';
import { requireRoles } from '../../middleware/roleGuard';
import { validate } from '../../middleware/validate';
import { requireLimit } from '../../middleware/checkLimit';
import { createDebtSchema, addPaymentSchema, quickCreateDebtSchema } from './debts.schema';

const router = Router();
const controller = new DebtsController();

router.use(authenticate);

router.get('/', controller.list);
router.get('/:id', controller.getById);
router.post('/', validate(createDebtSchema), requireLimit('transactions_count'), controller.create);
router.post('/quick', validate(quickCreateDebtSchema), requireLimit('transactions_count'), controller.quickCreate);
router.post('/payment', validate(createDebtSchema), requireLimit('transactions_count'), controller.addPaymentForCustomer);
router.post('/:id/payments', validate(addPaymentSchema), requireLimit('transactions_count'), controller.addPayment);
router.delete('/:id', requireRoles('shop_owner', 'admin'), controller.delete);

export default router;
