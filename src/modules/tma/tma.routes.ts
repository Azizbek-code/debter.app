import { Router } from 'express';
import { TmaController } from './tma.controller';
import { authenticate } from '../../middleware/auth';
import { validate } from '../../middleware/validate';
import { syncSchema } from './tma.schema';
import { tmaGeneralLimiter, tmaSyncLimiter } from '../../middleware/tmaRateLimiter';

const router = Router();
const controller = new TmaController();

router.use(authenticate);
router.use(tmaGeneralLimiter);

router.post('/init', controller.init);
router.post('/sync', tmaSyncLimiter, validate(syncSchema), controller.sync);

export default router;
