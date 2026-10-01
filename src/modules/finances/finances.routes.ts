import { Router } from 'express';
import { authenticate } from '../../middleware/auth';
import { validate } from '../../middleware/validate';
import { FinancesController } from './finances.controller';
import {
  cashEntryParamsSchema,
  cashEntryQuerySchema,
  cashSummaryQuerySchema,
  createCashEntrySchema,
} from './finances.schema';

const router = Router();
const controller = new FinancesController();

router.use(authenticate);
router.get('/summary', validate(cashSummaryQuerySchema, 'query'), controller.summary);
router.get('/entries', validate(cashEntryQuerySchema, 'query'), controller.list);
router.post('/entries', validate(createCashEntrySchema), controller.create);
router.delete('/entries/:id', validate(cashEntryParamsSchema, 'params'), controller.delete);

export default router;