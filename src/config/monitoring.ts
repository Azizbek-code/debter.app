import * as Sentry from '@sentry/node';
import { Request, Response, NextFunction } from 'express';

let isInitialized = false;

export function initMonitoring(): void {
  const dsn = process.env.SENTRY_DSN;

  if (!dsn) {
    console.log('Sentry DSN not configured, monitoring disabled');
    return;
  }

  Sentry.init({
    dsn,
    environment: process.env.NODE_ENV || 'development',
    tracesSampleRate: process.env.NODE_ENV === 'production' ? 0.1 : 1.0,
    integrations: [
      Sentry.httpIntegration(),
      Sentry.expressIntegration(),
    ],
  });

  isInitialized = true;
}

export function captureException(error: Error | unknown): void {
  if (isInitialized) {
    Sentry.captureException(error);
  }
}

export function captureMessage(message: string, level: 'info' | 'warning' | 'error' = 'info'): void {
  if (isInitialized) {
    Sentry.captureMessage(message, level);
  }
}

export function performanceMiddleware(req: Request, _res: Response, next: NextFunction): void {
  if (!isInitialized) {
    next();
    return;
  }

  Sentry.startSpan(
    {
      op: 'http.server',
      name: `${req.method} ${req.path}`,
    },
    () => {
      next();
    }
  );
}

export function sentryErrorHandler(err: Error, _req: Request, _res: Response, next: NextFunction): void {
  if (isInitialized) {
    Sentry.captureException(err);
  }
  next(err);
}
