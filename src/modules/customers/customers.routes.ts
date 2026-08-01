import { Router } from 'express';
import { CustomersController } from './customers.controller';
import { authenticate } from '../../middleware/auth';
import { validate } from '../../middleware/validate';
import { requireLimit } from '../../middleware/checkLimit';
import { createCustomerSchema, updateCustomerSchema } from './customers.schema';

const router = Router();
const controller = new CustomersController();

router.use(authenticate);

router.get('/', controller.list);
router.get('/:id', controller.getById);
router.post('/', validate(createCustomerSchema), requireLimit('customers_count'), controller.create);
router.put('/:id', validate(updateCustomerSchema), controller.update);
router.post('/:id/invite', controller.invite);
router.delete('/:id', controller.delete);

export default router;
