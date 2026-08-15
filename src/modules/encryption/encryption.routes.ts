import { Router } from 'express';
import { EncryptionController } from './encryption.controller';
import { authenticate } from '../../middleware/auth';
import { requireRoles } from '../../middleware/roleGuard';
import { validate } from '../../middleware/validate';
import { storeKeysSchema, encryptedTransactionSchema } from './encryption.schema';

const router = Router();
const controller = new EncryptionController();

router.use(authenticate);
router.use(requireRoles('shop_owner', 'admin'));

router.post('/keys', validate(storeKeysSchema), controller.storeKeys);
router.get('/keys', controller.getKeys);
router.post('/keys/recover', controller.recoverKeys);
router.post('/transactions', validate(encryptedTransactionSchema), controller.storeEncryptedTransaction);
router.get('/transactions', controller.getEncryptedTransactions);

export default router;
