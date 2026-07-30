jest.mock('../../../config/database', () => ({
  query: jest.fn(),
}));

jest.mock('../../../utils/logger', () => ({
  logger: { info: jest.fn(), error: jest.fn(), warn: jest.fn() },
}));

jest.mock('../../../utils/hash', () => ({
  hashPassword: jest.fn().mockResolvedValue('hashed'),
}));

import { Request, Response, NextFunction } from 'express';
import { setConsent, getMyReputation, getReputationByToken } from '../../../modules/reputation/reputation.controller';
import { query } from '../../../config/database';

const mockQuery = query as jest.MockedFunction<typeof query>;

function mockResult(rows: any[]) {
  return { rows, command: '', rowCount: rows.length, oid: 0, fields: [] } as any;
}

function createMockReq(overrides: any = {}): Partial<Request> {
  return {
    body: {},
    params: {},
    headers: {},
    ...overrides,
  };
}

function createMockRes(): Partial<Response> {
  const res: any = {};
  res.status = jest.fn().mockReturnValue(res);
  res.json = jest.fn().mockReturnValue(res);
  return res;
}

describe('ReputationController', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('setConsent', () => {
    it('rejects when no telegramUser attached (not TMA authenticated)', async () => {
      const req = createMockReq({ body: { consent: true } }) as Request;
      const res = createMockRes() as Response;
      const next = jest.fn();

      await setConsent(req, res, next);

      expect(res.status).toHaveBeenCalledWith(401);
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({ success: false })
      );
    });

    it('gives consent when telegramUser present', async () => {
      const req = createMockReq({
        body: { consent: true },
        telegramUser: { id: 123456789, first_name: 'Ali' },
      }) as any;
      const res = createMockRes() as Response;
      const next = jest.fn();

      mockQuery.mockResolvedValueOnce(mockResult([{
        telegram_id: 123456789,
        consent_given: true,
      }]));

      await setConsent(req, res, next);

      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({
          success: true,
          data: { consent_given: true },
        })
      );
    });

    it('revokes consent correctly', async () => {
      const req = createMockReq({
        body: { consent: false },
        telegramUser: { id: 123456789, first_name: 'Ali' },
      }) as any;
      const res = createMockRes() as Response;
      const next = jest.fn();

      mockQuery.mockResolvedValueOnce(mockResult([{
        telegram_id: 123456789,
        consent_given: false,
      }]));

      await setConsent(req, res, next);

      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({
          data: { consent_given: false },
        })
      );
    });
  });

  describe('getMyReputation', () => {
    it('rejects when no telegramUser (prevents JWT-only access)', async () => {
      const req = createMockReq({
        user: { userId: 'some-profile-id', role: 'shop_owner' },
        // No telegramUser → not TMA authenticated
      }) as any;
      const res = createMockRes() as Response;
      const next = jest.fn();

      await getMyReputation(req, res, next);

      expect(res.status).toHaveBeenCalledWith(401);
    });
  });

  describe('getReputationByToken', () => {
    it('does NOT return personal data (name, phone, shop name)', async () => {
      const req = createMockReq({ params: { token: 'test-token' } }) as Request;
      const res = createMockRes() as Response;
      const next = jest.fn();

      // Token lookup returns link
      mockQuery.mockResolvedValueOnce(mockResult([{
        customer_id: 'cust-1',
        telegram_id: '123456789',
      }]));
      // Consent
      mockQuery.mockResolvedValueOnce(mockResult([{ consent_given: true }]));
      // Score
      mockQuery.mockResolvedValueOnce(mockResult([{
        score: '85.00',
        shops_count: 3,
        last_calculated_at: '2026-07-01T03:00:00Z',
      }]));

      await getReputationByToken(req, res, next);

      expect(res.status).toHaveBeenCalledWith(200);
      const jsonCall = (res.json as jest.Mock).mock.calls[0][0];
      const data = jsonCall.data;

      // Verify NO personal data leaked
      expect(data.name).toBeUndefined();
      expect(data.phone).toBeUndefined();
      expect(data.customer_name).toBeUndefined();
      expect(data.shop_name).toBeUndefined();
      expect(data.owner_name).toBeUndefined();
      expect(data.telegram_id).toBeUndefined();

      // Verify only aggregated data
      expect(data.available).toBe(true);
      expect(data.score).toBe(85);
      expect(data.shops_count).toBe(3);
      expect(data.calculated_at).toBeDefined();
    });

    it('returns no_consent when consent revoked', async () => {
      const req = createMockReq({ params: { token: 'test-token' } }) as Request;
      const res = createMockRes() as Response;
      const next = jest.fn();

      // Token lookup
      mockQuery.mockResolvedValueOnce(mockResult([{
        customer_id: 'cust-1',
        telegram_id: '123456789',
      }]));
      // Consent check — revoked
      mockQuery.mockResolvedValueOnce(mockResult([{ consent_given: false }]));

      await getReputationByToken(req, res, next);

      const jsonCall = (res.json as jest.Mock).mock.calls[0][0];
      expect(jsonCall.data).toEqual({ available: false, reason: 'no_consent' });
    });

    it('returns insufficient_history when shops_count=1', async () => {
      const req = createMockReq({ params: { token: 'test-token' } }) as Request;
      const res = createMockRes() as Response;
      const next = jest.fn();

      mockQuery.mockResolvedValueOnce(mockResult([{
        customer_id: 'cust-1',
        telegram_id: '123456789',
      }]));
      mockQuery.mockResolvedValueOnce(mockResult([{ consent_given: true }]));
      mockQuery.mockResolvedValueOnce(mockResult([{
        score: '90.00',
        shops_count: 1,
        last_calculated_at: '2026-07-01T03:00:00Z',
      }]));

      await getReputationByToken(req, res, next);

      const jsonCall = (res.json as jest.Mock).mock.calls[0][0];
      expect(jsonCall.data).toEqual({ available: false, reason: 'insufficient_history' });
      expect(jsonCall.data.score).toBeUndefined();
    });
  });
});
