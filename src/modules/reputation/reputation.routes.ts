import { Router } from 'express';
import { authenticateTMA } from '../../middleware/telegramWebApp';
import { validate } from '../../middleware/validate';
import { consentSchema } from './reputation.schema';
import * as controller from './reputation.controller';

const router = Router();

// TMA-authenticated endpoints (only the debtor themselves can manage consent)
router.post('/consent', authenticateTMA, validate(consentSchema), controller.setConsent);
router.get('/consent', authenticateTMA, controller.getMyConsent);
router.get('/my-score', authenticateTMA, controller.getMyReputation);

export default router;
