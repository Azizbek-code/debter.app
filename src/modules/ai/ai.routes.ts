import { Router } from 'express';
import { AIController } from './ai.controller';
import { authenticate } from '../../middleware/auth';
import { validate } from '../../middleware/validate';
import { upload } from '../../middleware/upload';
import { aiLimiter, migrationLimiter } from '../../middleware/rateLimiter';
import { requireLimit } from '../../middleware/checkLimit';
import { chatMessageSchema, reminderTextSchema, batchConfirmSchema, voiceConfirmSchema } from './ai.schema';

const router = Router();
const controller = new AIController();

router.use(authenticate);

router.post('/voice', aiLimiter, requireLimit('ai_calls_count'), upload.single('audio'), controller.processVoice);
router.post('/voice-execute', aiLimiter, requireLimit('ai_calls_count'), upload.single('audio'), controller.voiceAndExecute);
router.post('/voice-confirm', validate(voiceConfirmSchema), controller.confirmVoice);
router.get('/identify-customer', controller.identifyCustomer);
router.post('/scan-receipt', aiLimiter, requireLimit('ai_calls_count'), upload.single('image'), controller.scanReceipt);
router.post('/scan-ledger', migrationLimiter, requireLimit('ai_calls_count'), upload.single('image'), controller.scanLedger);
router.post('/batch-confirm', validate(batchConfirmSchema), controller.confirmBatch);
router.post('/chat', aiLimiter, requireLimit('ai_calls_count'), validate(chatMessageSchema), controller.chat);
router.post('/chat-sync', aiLimiter, requireLimit('ai_calls_count'), validate(chatMessageSchema), controller.chatSync);
router.post('/generate-reminder', aiLimiter, requireLimit('ai_calls_count'), validate(reminderTextSchema), controller.generateReminder);
router.get('/financial-insight', aiLimiter, requireLimit('ai_calls_count'), controller.financialInsight);
router.get('/customer-insights', aiLimiter, requireLimit('ai_calls_count'), controller.customerInsights);

export default router;
