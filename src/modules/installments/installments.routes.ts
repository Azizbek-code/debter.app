import { Router } from 'express';
import { InstallmentsController } from './installments.controller';
import { authenticate } from '../../middleware/auth';
import { requireRoles } from '../../middleware/roleGuard';
import { validate } from '../../middleware/validate';
import { createContractSchema, recordPaymentSchema, createTemplateSchema } from './installments.schema';

const router = Router();
const controller = new InstallmentsController();

router.use(authenticate);

// Dashboard & stats
router.get('/dashboard', controller.getDashboard);
router.get('/overdue', controller.getOverdue);

// Contracts CRUD
router.get('/', controller.listContracts);
router.post('/', validate(createContractSchema), controller.createContract);

// Templates
router.get('/templates/list', controller.listTemplates);
router.post('/templates', validate(createTemplateSchema), controller.createTemplate);
router.delete('/templates/:id', requireRoles('shop_owner', 'admin'), controller.deleteTemplate);

router.get('/:id', controller.getContract);
router.get('/:id/contract-text', controller.generateContractText);
router.delete('/:id', requireRoles('shop_owner', 'admin'), controller.cancelContract);

// Payments
router.post('/payments/:paymentId', validate(recordPaymentSchema), controller.recordPayment);

export default router;
