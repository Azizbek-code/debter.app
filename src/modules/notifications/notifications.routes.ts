import { Router } from 'express';
import { NotificationsController } from './notifications.controller';
import { authenticate } from '../../middleware/auth';

const router = Router();
const controller = new NotificationsController();

router.use(authenticate);

router.post('/register-device', controller.registerDevice);
router.delete('/unregister-device', controller.unregisterDevice);
router.post('/test', controller.testNotification);

export default router;
