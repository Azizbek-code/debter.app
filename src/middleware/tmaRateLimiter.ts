import rateLimit from 'express-rate-limit';
import { Request } from 'express';

// General TMA rate limit: 30 requests per minute
export const tmaGeneralLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  keyGenerator: (req: Request) => {
    return req.user?.userId || req.ip || 'anonymous';
  },
  message: {
    success: false,
    message: 'TMA so\'rovlari limiti oshdi. 1 daqiqadan keyin urinib ko\'ring.',
  },
  standardHeaders: true,
  legacyHeaders: false,
});

// Sync endpoint: 5 requests per minute
export const tmaSyncLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 5,
  keyGenerator: (req: Request) => {
    return `sync_${req.user?.userId || req.ip || 'anonymous'}`;
  },
  message: {
    success: false,
    message: 'Sync so\'rovlari limiti oshdi. 1 daqiqadan keyin urinib ko\'ring.',
  },
  standardHeaders: true,
  legacyHeaders: false,
});

// Voice processing: 10 requests per minute
export const tmaVoiceLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 10,
  keyGenerator: (req: Request) => {
    return `voice_${req.user?.userId || req.ip || 'anonymous'}`;
  },
  message: {
    success: false,
    message: 'Ovozli so\'rovlar limiti oshdi. 1 daqiqadan keyin urinib ko\'ring.',
  },
  standardHeaders: true,
  legacyHeaders: false,
});
