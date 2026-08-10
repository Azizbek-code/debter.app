import { Router } from 'express';
import { ReceiptsController } from './receipts.controller';
import { authenticate } from '../../middleware/auth';
import { upload } from '../../middleware/upload';

const router = Router();
const controller = new ReceiptsController();

router.use(authenticate);

// Scenario B: client-generated receipt PNG -> public URL for share link-preview
router.post('/upload', upload.single('image'), controller.upload);

// Scenario A: client-generated receipt PNG -> deliver via Telegram bot to linked customer
router.post('/send-receipt', upload.single('image'), controller.sendReceipt);

export default router;
