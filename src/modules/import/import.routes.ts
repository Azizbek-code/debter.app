import { Router } from 'express';
import { authenticate } from '../../middleware/auth';
import { importUpload } from '../../middleware/upload';
import * as controller from './import.controller';

const router = Router();
router.use(authenticate);

router.post('/transactions', importUpload.single('file'), controller.previewImport);
router.post('/transactions/confirm', controller.confirmImport);

export default router;
