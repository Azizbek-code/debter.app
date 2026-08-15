import { Router } from 'express';
import { CurrencyController } from './currency.controller';
import { authenticate } from '../../middleware/auth';

const router = Router();
const controller = new CurrencyController();

router.use(authenticate);

router.get('/rates', controller.rates);
router.get('/convert', controller.convert);

export default router;
