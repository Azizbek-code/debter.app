import { Router } from 'express';
import { authenticate } from '../../middleware/auth';
import { validate } from '../../middleware/validate';
import { generalLimiter } from '../../middleware/rateLimiter';
import {
  generateTokenSchema,
  inviteSchema,
  paymentRequestSchema,
  disputeSchema,
  reviewPaymentSchema,
  resolveDisputeSchema,
  receiptParamsSchema,
} from './debtor.schema';
import * as controller from './debtor.controller';
import { getReputationByToken } from '../reputation/reputation.controller';

const router = Router();

// ============================================
// PUBLIC: Debtor-facing endpoints (token-based, no auth)
// ============================================

router.get('/public/:token', generalLimiter, controller.debtorLogin);
router.get('/public/:token/dashboard', generalLimiter, controller.debtorDashboard);
router.get('/public/:token/reputation-score', generalLimiter, getReputationByToken);
router.post('/public/:token/payment-request', generalLimiter, validate(paymentRequestSchema), controller.debtorSubmitPayment);
router.post('/public/:token/dispute', generalLimiter, validate(disputeSchema), controller.debtorSubmitDispute);

// ============================================
// PRIVATE: Owner-facing endpoints (JWT auth)
// ============================================

router.use(authenticate);

// Telegram QR deep link for debtors
router.get('/qr-link', controller.getQRDeepLink);
router.get('/linked-debtors', controller.getLinkedDebtors);
router.put('/link-customer/:linkId', controller.linkDebtorToCustomer);

// Send portal link via SMS/Telegram
router.post('/send-link/:customerId', controller.sendPortalLink);

// Token management
router.post('/tokens/:customerId', validate(generateTokenSchema, 'full'), controller.generateToken);
router.get('/tokens/:customerId', controller.getTokens);
router.delete('/tokens/:tokenId', controller.revokeToken);

// Invite customer to the bot via a 7-day deep link
router.post('/invite', validate(inviteSchema, 'full'), controller.createInvite);

// Server-rendered HTML receipt (for sharing / html2canvas)
router.get('/receipts/:customerId', validate(receiptParamsSchema, 'full'), controller.getReceiptHtml);

// Payment requests review
router.get('/payment-requests', controller.getPaymentRequests);
router.put('/payment-requests/:requestId', validate(reviewPaymentSchema, 'full'), controller.reviewPaymentRequest);

// Disputes management
router.get('/disputes', controller.getDisputes);
router.put('/disputes/:disputeId', validate(resolveDisputeSchema, 'full'), controller.resolveDispute);

export default router;
