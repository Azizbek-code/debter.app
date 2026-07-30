import { Request, Response, NextFunction } from 'express';
import multer from 'multer';
import { logger } from '../utils/logger';
import { captureException } from '../config/monitoring';

export function errorHandler(err: Error, req: Request, res: Response, _next: NextFunction): void {
  logger.error(err);

  if (res.headersSent) return;

  if (err instanceof multer.MulterError) {
    const messages: Record<string, string> = {
      LIMIT_FILE_SIZE: 'Fayl hajmi juda katta (max 15MB)',
      LIMIT_UNEXPECTED_FILE: 'Kutilmagan fayl maydoni',
    };
    res.status(400).json({
      success: false,
      message: messages[err.code] || `Fayl yuklashda xatolik: ${err.message}`,
    });
    return;
  }

  if (err.message?.includes('Ruxsat berilmagan fayl turi') || err.message?.includes('Faqat CSV')) {
    res.status(400).json({
      success: false,
      message: err.message,
    });
    return;
  }

  if (err.name === 'SyntaxError') {
    res.status(400).json({
      success: false,
      message: 'Noto\'g\'ri JSON format',
    });
    return;
  }

  const statusCode = (err as any).statusCode || 500;
  const message = statusCode === 500 ? 'Ichki server xatoligi' : err.message;

  // Report 500 errors to Sentry
  if (statusCode === 500) {
    captureException(err);
  }

  res.status(statusCode).json({
    success: false,
    message,
  });
}
