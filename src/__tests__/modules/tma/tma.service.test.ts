jest.mock('../../../config/database', () => ({
  query: jest.fn(),
}));

import { TmaService } from '../../../modules/tma/tma.service';
import { query } from '../../../config/database';

const mockQuery = query as jest.MockedFunction<typeof query>;

describe('TmaService', () => {
  let service: TmaService;

  beforeEach(() => {
    service = new TmaService();
    jest.clearAllMocks();
  });

  describe('initSession', () => {
    it('returns profile and stats', async () => {
      const mockProfile = {
        id: 'user-1',
        email: 'test@test.com',
        full_name: 'Test User',
        phone: '+998901234567',
        role: 'shop_owner',
        language: 'uz',
        business_name: 'Test Shop',
        telegram_id: '12345',
        currency: 'UZS',
        theme: 'light',
        created_at: '2024-01-01T00:00:00Z',
      };

      const mockStats = {
        total_debts: '500000',
        total_payments: '200000',
        active_customers: '10',
        pending_reminders: '3',
      };

      // Mock profile query
      mockQuery.mockResolvedValueOnce({
        rows: [mockProfile],
        command: '',
        rowCount: 1,
        oid: 0,
        fields: [],
      } as any);

      // Mock stats query
      mockQuery.mockResolvedValueOnce({
        rows: [mockStats],
        command: '',
        rowCount: 1,
        oid: 0,
        fields: [],
      } as any);

      const result = await service.initSession('user-1');

      expect(result.profile).toEqual(mockProfile);
      expect(result.stats).toEqual({
        total_debts: 500000,
        total_payments: 200000,
        active_customers: 10,
        pending_reminders: 3,
      });
    });

    it('throws 404 when user not found', async () => {
      mockQuery.mockResolvedValueOnce({
        rows: [],
        command: '',
        rowCount: 0,
        oid: 0,
        fields: [],
      } as any);

      await expect(service.initSession('nonexistent')).rejects.toThrow('Foydalanuvchi topilmadi');
    });
  });

  describe('syncOfflineData', () => {
    it('handles duplicates correctly', async () => {
      const transactions = [
        { client_id: 'tx-1', action: 'create_debt', payload: { customer_id: 'c1', amount: 1000 } },
        { client_id: 'tx-2', action: 'create_debt', payload: { customer_id: 'c2', amount: 2000 } },
      ];

      // First transaction: inserted (not a duplicate)
      mockQuery.mockResolvedValueOnce({
        rows: [{ id: 'sync-1' }],
        command: '',
        rowCount: 1,
        oid: 0,
        fields: [],
      } as any);

      // Process action for first transaction
      mockQuery.mockResolvedValueOnce({
        rows: [],
        command: '',
        rowCount: 1,
        oid: 0,
        fields: [],
      } as any);

      // Second transaction: duplicate (ON CONFLICT DO NOTHING returns empty)
      mockQuery.mockResolvedValueOnce({
        rows: [],
        command: '',
        rowCount: 0,
        oid: 0,
        fields: [],
      } as any);

      const result = await service.syncOfflineData('owner-1', transactions);

      expect(result.synced).toBe(1);
      expect(result.duplicates).toBe(1);
      expect(result.errors).toHaveLength(0);
    });

    it('processes create_debt action', async () => {
      const transactions = [
        {
          client_id: 'tx-1',
          action: 'create_debt',
          payload: { customer_id: 'c1', amount: 50000, description: 'Test debt', due_date: '2024-12-31' },
        },
      ];

      // Insert into offline_sync_queue
      mockQuery.mockResolvedValueOnce({
        rows: [{ id: 'sync-1' }],
        command: '',
        rowCount: 1,
        oid: 0,
        fields: [],
      } as any);

      // Process action: INSERT INTO transactions
      mockQuery.mockResolvedValueOnce({
        rows: [],
        command: '',
        rowCount: 1,
        oid: 0,
        fields: [],
      } as any);

      const result = await service.syncOfflineData('owner-1', transactions);

      expect(result.synced).toBe(1);
      expect(mockQuery).toHaveBeenCalledWith(
        expect.stringContaining("INSERT INTO transactions"),
        ['owner-1', 'c1', 50000, 'Test debt', '2024-12-31']
      );
    });

    it('processes create_payment action', async () => {
      const transactions = [
        {
          client_id: 'tx-2',
          action: 'create_payment',
          payload: { customer_id: 'c1', amount: 25000, description: 'Partial payment' },
        },
      ];

      // Insert into offline_sync_queue
      mockQuery.mockResolvedValueOnce({
        rows: [{ id: 'sync-2' }],
        command: '',
        rowCount: 1,
        oid: 0,
        fields: [],
      } as any);

      // Process action
      mockQuery.mockResolvedValueOnce({
        rows: [],
        command: '',
        rowCount: 1,
        oid: 0,
        fields: [],
      } as any);

      const result = await service.syncOfflineData('owner-1', transactions);

      expect(result.synced).toBe(1);
      expect(mockQuery).toHaveBeenCalledWith(
        expect.stringContaining("'payment'"),
        ['owner-1', 'c1', 25000, 'Partial payment']
      );
    });

    it('processes create_customer action', async () => {
      const transactions = [
        {
          client_id: 'tx-3',
          action: 'create_customer',
          payload: { name: 'New Customer', phone: '+998901111111', notes: 'Test notes' },
        },
      ];

      // Insert into offline_sync_queue
      mockQuery.mockResolvedValueOnce({
        rows: [{ id: 'sync-3' }],
        command: '',
        rowCount: 1,
        oid: 0,
        fields: [],
      } as any);

      // Process action
      mockQuery.mockResolvedValueOnce({
        rows: [],
        command: '',
        rowCount: 1,
        oid: 0,
        fields: [],
      } as any);

      const result = await service.syncOfflineData('owner-1', transactions);

      expect(result.synced).toBe(1);
      expect(mockQuery).toHaveBeenCalledWith(
        expect.stringContaining('INSERT INTO customers'),
        ['owner-1', 'New Customer', '+998901111111', 'Test notes']
      );
    });

    it('captures errors for failed transactions', async () => {
      const transactions = [
        { client_id: 'tx-err', action: 'unknown_action', payload: {} },
      ];

      // Insert into offline_sync_queue succeeds
      mockQuery.mockResolvedValueOnce({
        rows: [{ id: 'sync-err' }],
        command: '',
        rowCount: 1,
        oid: 0,
        fields: [],
      } as any);

      // processOfflineAction throws for unknown action
      mockQuery.mockRejectedValueOnce(new Error("Noma'lum action: unknown_action"));

      const result = await service.syncOfflineData('owner-1', transactions);

      expect(result.errors).toHaveLength(1);
      expect(result.errors[0]).toContain('tx-err');
    });
  });
});
