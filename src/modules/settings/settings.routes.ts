import { Router } from 'express';
import { SettingsController } from './settings.controller';
import { authenticate } from '../../middleware/auth';
import { requireRoles } from '../../middleware/roleGuard';
import { validate } from '../../middleware/validate';
import { upload } from '../../middleware/upload';
import { updateSettingsSchema } from './settings.schema';
import { changePasswordSchema } from '../auth/auth.schema';

const router = Router();
const controller = new SettingsController();

router.use(authenticate);

// Parolni hamma o'zgartira oladi (shaxsiy)
router.put('/change-password', validate(changePasswordSchema), controller.changePassword);

router.use(requireRoles('shop_owner', 'admin'));

router.get('/profile', controller.getProfile);
router.put('/preferences', validate(updateSettingsSchema), controller.updatePreferences);
router.post('/logo', upload.single('logo'), controller.uploadLogo);

export default router;
