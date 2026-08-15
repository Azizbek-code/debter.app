import { Router } from 'express';
import { GalleryController } from './gallery.controller';
import { authenticate } from '../../middleware/auth';
import { requireRoles } from '../../middleware/roleGuard';
import { validate } from '../../middleware/validate';
import { uploadUrlSchema, confirmSchema } from './gallery.schema';

const router = Router();
const controller = new GalleryController();

router.use(authenticate);

router.post('/upload-url', validate(uploadUrlSchema), controller.getUploadUrl);
router.post('/confirm', validate(confirmSchema), controller.confirm);
router.get('/', controller.list);
router.delete('/:id', requireRoles('shop_owner', 'admin'), controller.delete);

export default router;
