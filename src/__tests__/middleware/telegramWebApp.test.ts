import crypto from 'crypto';
import { Request, Response, NextFunction } from 'express';

jest.mock('../../config/database', () => ({
  query: jest.fn(),
}));

jest.mock('../../config/env', () => ({
  env: {
    TELEGRAM_BOT_TOKEN: 'test-bot-token-123',
  },
}));

jest.mock('../../utils/apiResponse', () => ({
  unauthorized: jest.fn((res: Response, message: string) => {
    res.status(401).json({ success: false, message });
  }),
}));

jest.mock('../../utils/hash', () => ({
  hashPassword: jest.fn().mockResolvedValue('hashed-password'),
}));

import { authenticateTMA } from '../../middleware/telegramWebApp';
import { query } from '../../config/database';
import { unauthorized } from '../../utils/apiResponse';

const mockQuery = query as jest.MockedFunction<typeof query>;
const mockUnauthorized = unauthorized as jest.MockedFunction<typeof unauthorized>;

function createValidInitData(botToken: string, overrides: Record<string, string> = {}): string {
  const user = JSON.stringify({ id: 12345, first_name: 'Test', last_name: 'User' });
  const authDate = Math.floor(Date.now() / 1000).toString();

  const params: Record<string, string> = {
    user: encodeURIComponent(user),
    auth_date: authDate,
    ...overrides,
  };

  // Build data_check_string
  const dataCheckPairs = Object.entries(params)
    .map(([key, value]) => `${key}=${value}`)
    .sort();
  const dataCheckString = dataCheckPairs.join('\n');

  // Compute hash
  const secretKey = crypto.createHmac('sha256', 'WebAppData').update(botToken).digest();
  const hash = crypto.createHmac('sha256', secretKey).update(dataCheckString).digest('hex');

  params.hash = hash;

  return new URLSearchParams(params).toString();
}

describe('authenticateTMA middleware', () => {
  let req: Partial<Request>;
  let res: Partial<Response>;
  let next: NextFunction;

  beforeEach(() => {
    req = {
      headers: {},
      body: {},
    };
    res = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn().mockReturnThis(),
    };
    next = jest.fn();
    jest.clearAllMocks();
  });

  it('returns 401 when no initData provided', () => {
    authenticateTMA(req as Request, res as Response, next);

    expect(mockUnauthorized).toHaveBeenCalledWith(res, 'Telegram initData taqdim etilmagan');
    expect(next).not.toHaveBeenCalled();
  });

  it('returns 401 for invalid hash', () => {
    const user = JSON.stringify({ id: 12345, first_name: 'Test' });
    const authDate = Math.floor(Date.now() / 1000).toString();
    const initData = `user=${encodeURIComponent(user)}&auth_date=${authDate}&hash=invalid-hash`;

    req.headers = { 'x-telegram-init-data': initData };

    authenticateTMA(req as Request, res as Response, next);

    expect(mockUnauthorized).toHaveBeenCalledWith(res, "Telegram imzo noto'g'ri");
    expect(next).not.toHaveBeenCalled();
  });

  it('validates correctly signed initData', async () => {
    const initData = createValidInitData('test-bot-token-123');
    req.headers = { 'x-telegram-init-data': initData };

    mockQuery.mockResolvedValueOnce({
      rows: [{ id: 'db-user-id', role: 'shop_owner' }],
      command: '',
      rowCount: 1,
      oid: 0,
      fields: [],
    } as any);

    authenticateTMA(req as Request, res as Response, next);

    // Wait for the async findOrCreateUser to resolve
    await new Promise(resolve => setTimeout(resolve, 50));

    expect(next).toHaveBeenCalled();
    expect(req.user).toEqual({ userId: 'db-user-id', role: 'shop_owner' });
  });

  it('rejects expired auth_date', () => {
    const expiredAuthDate = (Math.floor(Date.now() / 1000) - 7200).toString(); // 2 hours ago
    const initData = createValidInitData('test-bot-token-123', { auth_date: expiredAuthDate });
    req.headers = { 'x-telegram-init-data': initData };

    authenticateTMA(req as Request, res as Response, next);

    expect(mockUnauthorized).toHaveBeenCalledWith(res, "Telegram autentifikatsiya muddati o'tgan");
    expect(next).not.toHaveBeenCalled();
  });
});
