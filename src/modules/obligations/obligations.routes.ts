import { Router } from 'express';
import { ObligationsController } from './obligations.controller';
import { authenticate } from '../../middleware/auth';
import { requireRoles } from '../../middleware/roleGuard';
import { validate } from '../../middleware/validate';
import { createObligationSchema, updateObligationSchema } from './obligations.schema';

const router = Router();
const controller = new ObligationsController();

router.use(authenticate);

router.get('/', controller.list);
router.get('/summary', controller.getSummary);
router.post('/', validate(createObligationSchema), controller.create);
router.put('/:id', validate(updateObligationSchema), controller.update);
router.post('/:id/toggle', controller.toggleActive);
router.post('/:id/pay', controller.pay);
router.post('/:id/unpay', controller.unpay);
router.delete('/:id', requireRoles('shop_owner', 'admin'), controller.delete);

export default router;
