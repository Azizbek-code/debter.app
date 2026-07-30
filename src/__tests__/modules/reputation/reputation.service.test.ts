jest.mock('../../../config/database', () => ({
  query: jest.fn(),
}));

jest.mock('../../../utils/logger', () => ({
  logger: { info: jest.fn(), error: jest.fn(), warn: jest.fn() },
}));

import { ReputationService, MIN_SHOPS_FOR_REPUTATION } from '../../../modules/reputation/reputation.service';
import { query } from '../../../config/database';

const mockQuery = query as jest.MockedFunction<typeof query>;

function mockResult(rows: any[]) {
  return { rows, command: '', rowCount: rows.length, oid: 0, fields: [] } as any;
}

describe('ReputationService', () => {
  let service: ReputationService;

  beforeEach(() => {
    service = new ReputationService();
    jest.clearAllMocks();
  });

  describe('getReputationScore', () => {
    it('returns no_consent when consent not given', async () => {
      mockQuery.mockResolvedValueOnce(mockResult([{ consent_given: false }]));

      const result = await service.getReputationScore(123456789);

      expect(result).toEqual({ available: false, reason: 'no_consent' });
    });

    it('returns no_consent when consent row does not exist', async () => {
      mockQuery.mockResolvedValueOnce(mockResult([]));

      const result = await service.getReputationScore(123456789);

      expect(result).toEqual({ available: false, reason: 'no_consent' });
    });

    it('returns insufficient_history when shops_count < MIN_SHOPS', async () => {
      mockQuery.mockResolvedValueOnce(mockResult([{ consent_given: true }]));
      mockQuery.mockResolvedValueOnce(mockResult([{
        score: '75.00',
        shops_count: 1,
        last_calculated_at: '2026-07-01T00:00:00Z',
      }]));

      const result = await service.getReputationScore(123456789);

      expect(result).toEqual({ available: false, reason: 'insufficient_history' });
      expect(result.score).toBeUndefined();
    });

    it('returns score when consent given and shops_count >= MIN_SHOPS', async () => {
      mockQuery.mockResolvedValueOnce(mockResult([{ consent_given: true }]));
      mockQuery.mockResolvedValueOnce(mockResult([{
        score: '85.50',
        shops_count: 3,
        last_calculated_at: '2026-07-01T03:00:00Z',
      }]));

      const result = await service.getReputationScore(123456789);

      expect(result).toEqual({
        available: true,
        score: 85.50,
        shops_count: 3,
        calculated_at: '2026-07-01T03:00:00Z',
      });
    });

    it('returns no_data when consent given but no score calculated yet', async () => {
      mockQuery.mockResolvedValueOnce(mockResult([{ consent_given: true }]));
      mockQuery.mockResolvedValueOnce(mockResult([]));

      const result = await service.getReputationScore(123456789);

      expect(result).toEqual({ available: false, reason: 'no_data' });
    });
  });

  describe('getReputationByToken', () => {
    it('returns no_consent when token has no linked telegram_id', async () => {
      mockQuery.mockResolvedValueOnce(mockResult([]));

      const result = await service.getReputationByToken('some-invalid-token');

      expect(result).toEqual({ available: false, reason: 'no_consent' });
    });

    it('returns score when valid token with consent', async () => {
      // Token lookup
      mockQuery.mockResolvedValueOnce(mockResult([{
        customer_id: 'cust-1',
        telegram_id: '123456789',
      }]));
      // Consent check
      mockQuery.mockResolvedValueOnce(mockResult([{ consent_given: true }]));
      // Score lookup
      mockQuery.mockResolvedValueOnce(mockResult([{
        score: '90.00',
        shops_count: 2,
        last_calculated_at: '2026-07-01T03:00:00Z',
      }]));

      const result = await service.getReputationByToken('valid-token-abc');

      expect(result).toEqual({
        available: true,
        score: 90.00,
        shops_count: 2,
        calculated_at: '2026-07-01T03:00:00Z',
      });
    });
  });

  describe('calculateReputationScore', () => {
    it('does nothing when consent is not given', async () => {
      mockQuery.mockResolvedValueOnce(mockResult([{ consent_given: false }]));

      await service.calculateReputationScore(123456789);

      expect(mockQuery).toHaveBeenCalledTimes(1);
    });

    it('sets score=NULL when no closed debts', async () => {
      // Consent check
      mockQuery.mockResolvedValueOnce(mockResult([{ consent_given: true }]));
      // Get links
      mockQuery.mockResolvedValueOnce(mockResult([
        { customer_id: 'cust-1', owner_id: 'owner-1' },
      ]));
      // Get disputes
      mockQuery.mockResolvedValueOnce(mockResult([]));
      // Get debts for cust-1/owner-1 — one open debt
      mockQuery.mockResolvedValueOnce(mockResult([{
        id: 'tx-1',
        amount: '100000',
        due_date: '2026-08-01',
        created_at: '2026-07-01',
        paid_amount: '50000', // Not fully paid, so not closed
        first_payment_date: null,
      }]));
      // Upsert consent ensure
      mockQuery.mockResolvedValueOnce(mockResult([]));
      // Upsert score
      mockQuery.mockResolvedValueOnce(mockResult([]));

      await service.calculateReputationScore(123456789);

      // Check the upsert was called with score=null (no rated debts)
      const lastCall = mockQuery.mock.calls[mockQuery.mock.calls.length - 1];
      expect(lastCall[1]).toContain(null); // score should be null
      expect(lastCall[1]?.[2]).toBe(0); // closed_debts_count = 0
    });

    it('sets score=NULL when closed debts have no due_date', async () => {
      // Consent check
      mockQuery.mockResolvedValueOnce(mockResult([{ consent_given: true }]));
      // Get links
      mockQuery.mockResolvedValueOnce(mockResult([
        { customer_id: 'cust-1', owner_id: 'owner-1' },
      ]));
      // Get disputes
      mockQuery.mockResolvedValueOnce(mockResult([]));
      // Debt is closed but has no due_date — should NOT count as on_time or late
      mockQuery.mockResolvedValueOnce(mockResult([{
        id: 'tx-1',
        amount: '50000',
        due_date: null,
        created_at: '2026-06-01',
        paid_amount: '50000',
        first_payment_date: '2026-06-20',
      }]));
      // Upsert consent ensure
      mockQuery.mockResolvedValueOnce(mockResult([]));
      // Upsert score
      mockQuery.mockResolvedValueOnce(mockResult([]));

      await service.calculateReputationScore(123456789);

      const upsertCall = mockQuery.mock.calls[mockQuery.mock.calls.length - 1];
      const params = upsertCall[1] as any[];
      expect(params[1]).toBe(1); // total_debts_count = 1
      expect(params[2]).toBe(1); // closed_debts_count = 1
      expect(params[3]).toBe(0); // on_time = 0 (no due_date to compare)
      expect(params[4]).toBe(0); // late = 0
      expect(params[6]).toBe(null); // score = NULL (0 rated debts)
    });

    it('excludes disputed transactions from score calculation', async () => {
      // Consent check
      mockQuery.mockResolvedValueOnce(mockResult([{ consent_given: true }]));
      // Get links
      mockQuery.mockResolvedValueOnce(mockResult([
        { customer_id: 'cust-1', owner_id: 'owner-1' },
      ]));
      // Get disputes — tx-2 is disputed
      mockQuery.mockResolvedValueOnce(mockResult([{ transaction_id: 'tx-2' }]));
      // Get debts — tx-1 (on-time) and tx-2 (disputed, should be skipped)
      mockQuery.mockResolvedValueOnce(mockResult([
        {
          id: 'tx-1',
          amount: '50000',
          due_date: '2026-06-30',
          created_at: '2026-06-01',
          paid_amount: '50000',
          first_payment_date: '2026-06-25',
        },
        {
          id: 'tx-2',
          amount: '100000',
          due_date: '2026-06-15',
          created_at: '2026-05-15',
          paid_amount: '100000',
          first_payment_date: '2026-07-01', // would be late — but should be excluded
        },
      ]));
      // Upsert consent ensure
      mockQuery.mockResolvedValueOnce(mockResult([]));
      // Upsert score
      mockQuery.mockResolvedValueOnce(mockResult([]));

      await service.calculateReputationScore(123456789);

      // tx-2 is disputed, so only tx-1 counts: 1 closed, 1 on-time → score=100
      const upsertCall = mockQuery.mock.calls[mockQuery.mock.calls.length - 1];
      const params = upsertCall[1] as any[];
      expect(params[1]).toBe(1); // total_debts_count (only tx-1 counted)
      expect(params[2]).toBe(1); // closed_debts_count
      expect(params[3]).toBe(1); // on_time_payments_count
      expect(params[4]).toBe(0); // late_payments_count
      expect(params[6]).toBe(100); // score = 1/1 * 100
    });

    it('correctly calculates mixed on-time and late payments', async () => {
      // Consent check
      mockQuery.mockResolvedValueOnce(mockResult([{ consent_given: true }]));
      // Get links — 2 shops
      mockQuery.mockResolvedValueOnce(mockResult([
        { customer_id: 'cust-1', owner_id: 'owner-1' },
        { customer_id: 'cust-2', owner_id: 'owner-2' },
      ]));
      // No disputes
      mockQuery.mockResolvedValueOnce(mockResult([]));
      // Debts for owner-1: 2 closed, both on-time (have due_date)
      mockQuery.mockResolvedValueOnce(mockResult([
        { id: 'tx-1', amount: '10000', due_date: '2026-05-01', created_at: '2026-04-01', paid_amount: '10000', first_payment_date: '2026-04-28' },
        { id: 'tx-2', amount: '20000', due_date: '2026-05-15', created_at: '2026-04-15', paid_amount: '20000', first_payment_date: '2026-05-10' },
      ]));
      // Debts for owner-2: 1 closed, late (has due_date)
      mockQuery.mockResolvedValueOnce(mockResult([
        { id: 'tx-3', amount: '30000', due_date: '2026-04-01', created_at: '2026-03-01', paid_amount: '30000', first_payment_date: '2026-04-15' },
      ]));
      // Upsert consent ensure
      mockQuery.mockResolvedValueOnce(mockResult([]));
      // Upsert score
      mockQuery.mockResolvedValueOnce(mockResult([]));

      await service.calculateReputationScore(123456789);

      const upsertCall = mockQuery.mock.calls[mockQuery.mock.calls.length - 1];
      const params = upsertCall[1] as any[];
      expect(params[1]).toBe(3); // total_debts_count
      expect(params[2]).toBe(3); // closed_debts_count
      expect(params[3]).toBe(2); // on_time_payments_count
      expect(params[4]).toBe(1); // late_payments_count
      // score = on_time / (on_time + late) = 2/3 * 100 = 66.67
      expect(params[6]).toBeCloseTo(66.67, 1);
      expect(params[7]).toBe(2); // shops_count
    });
  });

  describe('consent management', () => {
    it('giveConsent creates/updates consent record', async () => {
      mockQuery.mockResolvedValueOnce(mockResult([{
        telegram_id: 123456789,
        consent_given: true,
        consent_given_at: '2026-07-29T00:00:00Z',
      }]));

      const result = await service.giveConsent(123456789);

      expect(result).toEqual({ consent_given: true });
      expect(mockQuery).toHaveBeenCalledWith(
        expect.stringContaining('INSERT INTO reputation_consents'),
        [123456789]
      );
    });

    it('revokeConsent sets consent_given=false', async () => {
      mockQuery.mockResolvedValueOnce(mockResult([{
        telegram_id: 123456789,
        consent_given: false,
        consent_revoked_at: '2026-07-29T00:00:00Z',
      }]));

      const result = await service.revokeConsent(123456789);

      expect(result).toEqual({ consent_given: false });
    });
  });

  describe('MIN_SHOPS_FOR_REPUTATION constant', () => {
    it('is set to 2', () => {
      expect(MIN_SHOPS_FOR_REPUTATION).toBe(2);
    });
  });
});
