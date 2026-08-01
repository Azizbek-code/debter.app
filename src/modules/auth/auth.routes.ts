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
  phoneRegisterSchema,
  phoneConfirmSchema,
  phoneOtpRequestSchema,
  phoneOtpVerifySchema,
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

// Phone-based auth (SMS OTP)
router.post('/phone/register', authLimiter, validate(phoneRegisterSchema), controller.phoneRegister);
router.post('/phone/confirm', validate(phoneConfirmSchema), controller.phoneConfirm);
router.post('/phone/otp/request', otpLimiter, validate(phoneOtpRequestSchema), controller.requestPhoneOTP);
router.post('/phone/otp/verify', validate(phoneOtpVerifySchema), controller.verifyPhoneOTP);

// Protected routes
router.post('/logout', authenticate, controller.logout);
router.get('/profile', authenticate, controller.getProfile);
router.put('/profile', authenticate, validate(updateProfileSchema), controller.updateProfile);
router.put('/change-password', authenticate, validate(changePasswordSchema), controller.changePassword);

export default router;
