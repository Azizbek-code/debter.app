import { Router } from 'express';
import { RemindersController } from './reminders.controller';
import { authenticate } from '../../middleware/auth';
import { validate } from '../../middleware/validate';
import { createReminderSchema } from './reminders.schema';

const router = Router();
const controller = new RemindersController();

router.use(authenticate);

router.get('/', controller.list);
router.post('/', validate(createReminderSchema), controller.create);
router.post('/quick-send', controller.quickSend);
router.post('/:id/send', controller.send);
router.post('/:id/cancel', controller.cancel);
router.delete('/:id', controller.delete);

export default router;
