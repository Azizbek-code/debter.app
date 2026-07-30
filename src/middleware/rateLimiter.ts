import rateLimit from 'express-rate-limit';
import { env } from '../config/env';

export const generalLimiter = rateLimit({
  windowMs: parseInt(env.RATE_LIMIT_WINDOW_MS),
  max: parseInt(env.RATE_LIMIT_MAX),
  message: {
    success: false,
    message: 'Juda ko\'p so\'rov. Iltimos, biroz kuting.',
  },
  standardHeaders: true,
  legacyHeaders: false,
});

export const otpLimiter = rateLimit({
  windowMs: 5 * 60 * 1000, // 5 minutes
  max: 3,
  message: {
    success: false,
    message: 'OTP so\'rovlari limiti oshdi. 5 daqiqadan keyin urinib ko\'ring.',
  },
  standardHeaders: true,
  legacyHeaders: false,
});

export const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 10,
  message: {
    success: false,
    message: 'Kirish urinishlari limiti oshdi. 15 daqiqadan keyin urinib ko\'ring.',
  },
  standardHeaders: true,
  legacyHeaders: false,
});

export const aiLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  max: 60,
  message: {
    success: false,
    message: 'AI so\'rovlari limiti oshdi. 1 soatdan keyin urinib ko\'ring.',
  },
  standardHeaders: true,
  legacyHeaders: false,
});

export const migrationLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  max: 10,
  message: {
    success: false,
    message: 'Skanerlash limiti oshdi. 1 soatdan keyin urinib ko\'ring.',
  },
  standardHeaders: true,
  legacyHeaders: false,
});
