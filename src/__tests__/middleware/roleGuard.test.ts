import { Request, Response, NextFunction } from 'express';
import { requireRoles } from '../../middleware/roleGuard';

jest.mock('../../utils/apiResponse', () => ({
  forbidden: jest.fn((res: Response, message: string) => {
    res.status(403).json({ success: false, message });
  }),
}));

import { forbidden } from '../../utils/apiResponse';

const mockForbidden = forbidden as jest.MockedFunction<typeof forbidden>;

describe('requireRoles middleware', () => {
  let req: Partial<Request>;
  let res: Partial<Response>;
  let next: NextFunction;

  beforeEach(() => {
    res = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn().mockReturnThis(),
    };
    next = jest.fn();
    jest.clearAllMocks();
  });

  it('allows matching role through', () => {
    req = { user: { userId: 'u1', role: 'shop_owner' } };
    const guard = requireRoles('shop_owner', 'admin');

    guard(req as Request, res as Response, next);

    expect(next).toHaveBeenCalled();
    expect(mockForbidden).not.toHaveBeenCalled();
  });

  it('rejects a cashier from owner-only routes', () => {
    req = { user: { userId: 'u1', role: 'cashier' } };
    const guard = requireRoles('shop_owner', 'admin');

    guard(req as Request, res as Response, next);

    expect(next).not.toHaveBeenCalled();
    expect(mockForbidden).toHaveBeenCalledWith(res, 'Bu amal uchun ruxsat yo\'q');
  });

  it('rejects unauthenticated requests', () => {
    req = {};
    const guard = requireRoles('shop_owner', 'admin');

    guard(req as Request, res as Response, next);

    expect(next).not.toHaveBeenCalled();
    expect(mockForbidden).toHaveBeenCalled();
  });

  it('allows manager on manager-level routes', () => {
    req = { user: { userId: 'u1', role: 'manager' } };
    const guard = requireRoles('shop_owner', 'manager', 'admin');

    guard(req as Request, res as Response, next);

    expect(next).toHaveBeenCalled();
  });
});
