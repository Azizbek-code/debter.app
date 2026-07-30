import { Router } from 'express';
import { AuthController } from './auth.controller';
import { authenticate } from '../../middleware/auth';
import { validate } from '../../middleware/validate';
import { authLimiter, otpLimiter } from '../../middleware/rateLimiter';
import {
  registerSchema,
  loginSchema,
  refreshTokenSchema,
  otpRequestSchema,
  otpVerifySchema,
  updateProfileSchema,
  changePasswordSchema,
  resetPasswordRequestSchema,
  resetPasswordSchema,
  telegramLoginSchema,
} from './auth.schema';

const router = Router();
const controller = new AuthController();

// Public routes
router.post('/register', authLimiter, validate(registerSchema), controller.register);
router.post('/login', authLimiter, validate(loginSchema), controller.login);
router.post('/refresh-token', validate(refreshTokenSchema), controller.refreshToken);
router.post('/otp/request', otpLimiter, validate(otpRequestSchema), controller.requestOTP);
router.post('/otp/verify', validate(otpVerifySchema), controller.verifyOTP);
router.post('/telegram-login', validate(telegramLoginSchema), controller.telegramLogin);
router.post('/password-reset/request', authLimiter, validate(resetPasswordRequestSchema), controller.requestPasswordReset);
router.post('/password-reset/confirm', validate(resetPasswordSchema), controller.resetPassword);

// Protected routes
router.post('/logout', authenticate, controller.logout);
router.get('/profile', authenticate, controller.getProfile);
router.put('/profile', authenticate, validate(updateProfileSchema), controller.updateProfile);
router.put('/change-password', authenticate, validate(changePasswordSchema), controller.changePassword);

export default router;
