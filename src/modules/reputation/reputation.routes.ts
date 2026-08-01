import { Router } from 'express';
import { authenticate } from '../../middleware/auth';
import { validate } from '../../middleware/validate';
import { consentSchema } from './reputation.schema';
import * as controller from './reputation.controller';

const router = Router();

router.post('/consent', authenticate, validate(consentSchema), controller.setConsent);
router.get('/consent', authenticate, controller.getMyConsent);
router.get('/my-score', authenticate, controller.getMyReputation);

export default router;
