jest.mock('../../config/env', () => ({
  env: {
    PORT: '3000',
    NODE_ENV: 'test',
    DATABASE_URL: 'postgresql://postgres:postgres@localhost:5432/debter_test',
    JWT_SECRET: 'test-secret-key-that-is-at-least-32-chars',
    JWT_REFRESH_SECRET: 'test-refresh-secret-key-at-least-32-chars',
    JWT_EXPIRES_IN: '15m',
    JWT_REFRESH_EXPIRES_IN: '7d',
    GROQ_API_KEY: 'test-groq-key',
    GEMINI_API_KEY: 'test-gemini-key',
    SMTP_HOST: 'localhost',
    SMTP_PORT: '1025',
    SMTP_USER: 'test',
    SMTP_PASS: 'test',
    SMTP_FROM: 'test@test.com',
    RATE_LIMIT_WINDOW_MS: '60000',
    RATE_LIMIT_MAX: '100',
    MAX_FILE_SIZE: '10485760',
    UPLOAD_DIR: './uploads',
    FRONTEND_URL: 'http://localhost:5173',
  },
}));

jest.mock('../../config/database', () => ({
  query: jest.fn(),
  pool: { end: jest.fn() },
}));

jest.mock('../../config/monitoring', () => ({
  captureException: jest.fn(),
  captureMessage: jest.fn(),
  initMonitoring: jest.fn(),
  performanceMiddleware: jest.fn((_req: any, _res: any, next: any) => next()),
  sentryErrorHandler: jest.fn((_err: any, _req: any, _res: any, next: any) => next()),
}));

jest.mock('../../config/swagger', () => ({
  swaggerSpec: {},
  swaggerUi: {
    serve: [(_req: any, _res: any, next: any) => next()],
    setup: () => (_req: any, _res: any, next: any) => next(),
  },
}));

import request from 'supertest';
import app from '../../app';

describe('Health Check', () => {
  it('GET /api/health returns 200 with status ok', async () => {
    const res = await request(app).get('/api/health');

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
    expect(res.body.timestamp).toBeDefined();
  });
});
