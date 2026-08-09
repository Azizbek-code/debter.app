jest.mock('../../../config/database', () => ({
  query: jest.fn(),
  pool: { query: jest.fn() },
}));

jest.mock('../../../utils/encryption', () => ({
  encrypt: jest.fn(),
  decrypt: jest.fn(),
  encryptTransaction: jest.fn(),
  isEncrypted: jest.fn(() => false),
}));

import { DebtsService } from '../../../modules/debts/debts.service';
import { query } from '../../../config/database';

const mockQuery = query as jest.MockedFunction<typeof query>;

describe('DebtsService payment cap', () => {
  let service: DebtsService;

  beforeEach(() => {
    service = new DebtsService();
    jest.clearAllMocks();
  });

  describe('addPaymentForCustomer', () => {
    it('rejects a payment that exceeds the outstanding balance', async () => {
      mockQuery.mockImplementation((async (sql: string) => {
        if (sql.includes('FROM customers')) {
          return { rows: [{ id: 'c1' }] } as any;
        }
        if (sql.includes('as balance')) {
          return { rows: [{ balance: '100000' }] } as any;
        }
        if (sql.includes('encryption_enabled')) {
          return { rows: [{ encryption_enabled: false }] } as any;
        }
        return { rows: [] } as any;
      }) as any);

      await expect(
        service.addPaymentForCustomer('owner-1', { customer_id: 'c1', amount: 150000 })
      ).rejects.toMatchObject({ statusCode: 400 });

      const insertCall = mockQuery.mock.calls.find((c) => String(c[0]).includes('INSERT INTO transactions'));
      expect(insertCall).toBeUndefined();
    });

    it('allows a payment within the outstanding balance', async () => {
      mockQuery.mockImplementation((async (sql: string) => {
        if (sql.includes('FROM customers')) {
          return { rows: [{ id: 'c1' }] } as any;
        }
        if (sql.includes('as balance')) {
          return { rows: [{ balance: '100000' }] } as any;
        }
        if (sql.includes('encryption_enabled')) {
          return { rows: [{ encryption_enabled: false }] } as any;
        }
        if (sql.includes('INSERT INTO transactions')) {
          return { rows: [{ id: 'tx1', amount: 100000, type: 'payment' }] } as any;
        }
        return { rows: [] } as any;
      }) as any);

      const result = await service.addPaymentForCustomer('owner-1', { customer_id: 'c1', amount: 100000 });
      expect(result.id).toBe('tx1');
    });
  });

  describe('addPayment', () => {
    it('rejects a payment that exceeds the debt remaining amount', async () => {
      mockQuery.mockImplementation((async (sql: string) => {
        if (sql.includes('FROM transactions WHERE id')) {
          return { rows: [{ id: 'd1', customer_id: 'c1', amount: 200000 }] } as any;
        }
        if (sql.includes('as remaining')) {
          return { rows: [{ remaining: '50000' }] } as any;
        }
        return { rows: [] } as any;
      }) as any);

      await expect(
        service.addPayment('owner-1', 'd1', { amount: 60000 })
      ).rejects.toMatchObject({ statusCode: 400 });
    });

    it('allows a payment within the debt remaining amount', async () => {
      mockQuery.mockImplementation((async (sql: string) => {
        if (sql.includes('FROM transactions WHERE id')) {
          return { rows: [{ id: 'd1', customer_id: 'c1', amount: 200000 }] } as any;
        }
        if (sql.includes('as remaining')) {
          return { rows: [{ remaining: '50000' }] } as any;
        }
        if (sql.includes('encryption_enabled')) {
          return { rows: [{ encryption_enabled: false }] } as any;
        }
        if (sql.includes('INSERT INTO transactions')) {
          return { rows: [{ id: 'tx1', amount: 50000, type: 'payment' }] } as any;
        }
        return { rows: [] } as any;
      }) as any);

      const result = await service.addPayment('owner-1', 'd1', { amount: 50000 });
      expect(result.id).toBe('tx1');
    });
  });
});
