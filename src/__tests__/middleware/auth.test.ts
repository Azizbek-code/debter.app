import { Request, Response, NextFunction } from 'express';
import { authenticate } from '../../middleware/auth';

jest.mock('../../utils/jwt', () => ({
  verifyAccessToken: jest.fn(),
}));

jest.mock('../../utils/apiResponse', () => ({
  unauthorized: jest.fn((res: Response, message: string) => {
    res.status(401).json({ success: false, message });
  }),
}));

import { verifyAccessToken } from '../../utils/jwt';
import { unauthorized } from '../../utils/apiResponse';

const mockVerifyAccessToken = verifyAccessToken as jest.MockedFunction<typeof verifyAccessToken>;
const mockUnauthorized = unauthorized as jest.MockedFunction<typeof unauthorized>;

describe('authenticate middleware', () => {
  let req: Partial<Request>;
  let res: Partial<Response>;
  let next: NextFunction;

  beforeEach(() => {
    req = {
      headers: {},
    };
    res = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn().mockReturnThis(),
    };
    next = jest.fn();
    jest.clearAllMocks();
  });

  it('returns 401 when no token provided', () => {
    req.headers = {};

    authenticate(req as Request, res as Response, next);

    expect(mockUnauthorized).toHaveBeenCalledWith(res, 'Token taqdim etilmagan');
    expect(next).not.toHaveBeenCalled();
  });

  it('returns 401 when authorization header does not start with Bearer', () => {
    req.headers = { authorization: 'Basic some-token' };

    authenticate(req as Request, res as Response, next);

    expect(mockUnauthorized).toHaveBeenCalledWith(res, 'Noto\'g\'ri auth format');
    expect(next).not.toHaveBeenCalled();
  });

  it('returns 401 for invalid token', () => {
    req.headers = { authorization: 'Bearer invalid-token' };
    mockVerifyAccessToken.mockImplementation(() => {
      throw new Error('Invalid token');
    });

    authenticate(req as Request, res as Response, next);

    expect(mockUnauthorized).toHaveBeenCalledWith(res, "Noto'g'ri token");
    expect(next).not.toHaveBeenCalled();
  });

  it('returns 401 for expired token', () => {
    req.headers = { authorization: 'Bearer expired-token' };
    const error = new Error('Token expired');
    error.name = 'TokenExpiredError';
    mockVerifyAccessToken.mockImplementation(() => {
      throw error;
    });

    authenticate(req as Request, res as Response, next);

    expect(mockUnauthorized).toHaveBeenCalledWith(res, 'Token muddati tugagan');
    expect(next).not.toHaveBeenCalled();
  });

  it('sets req.user for valid token and calls next()', () => {
    const payload = { userId: 'user-123', role: 'shop_owner' };
    req.headers = { authorization: 'Bearer valid-token' };
    mockVerifyAccessToken.mockReturnValue(payload);

    authenticate(req as Request, res as Response, next);

    expect(req.user).toEqual(payload);
    expect(next).toHaveBeenCalled();
    expect(mockUnauthorized).not.toHaveBeenCalled();
  });
});
