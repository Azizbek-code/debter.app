jest.mock('../../../config/database', () => ({
  query: jest.fn(),
}));

jest.mock('../../../utils/encryption', () => ({
  encrypt: jest.fn(),
  decrypt: jest.fn(),
  encryptCustomer: jest.fn(),
  isEncrypted: jest.fn(() => false),
}));

import { CustomersService } from '../../../modules/customers/customers.service';
import { query } from '../../../config/database';

const mockQuery = query as jest.MockedFunction<typeof query>;

describe('CustomersService is_linked', () => {
  let service: CustomersService;

  beforeEach(() => {
    service = new CustomersService();
    jest.clearAllMocks();
  });

  it('exposes is_linked on list items', async () => {
    mockQuery.mockImplementation((async (sql: string) => {
      if (String(sql).includes('COUNT(*)')) {
        return { rows: [{ count: '1' }] } as any;
      }
      return {
        rows: [
          { id: 'c1', name: 'Ikrom', total_debt: '50000', total_paid: '0', is_linked: true },
          { id: 'c2', name: 'Vali', total_debt: '0', total_paid: '0', is_linked: false },
        ],
      } as any;
    }) as any);

    const result = await service.list('owner-1');
    expect(result.customers).toHaveLength(2);
    expect(result.customers[0].is_linked).toBe(true);
    expect(result.customers[1].is_linked).toBe(false);
  });

  it('exposes is_linked on customer detail', async () => {
    mockQuery.mockImplementation((async (sql: string) => {
      if (String(sql).includes('FROM transactions')) {
        return { rows: [] } as any;
      }
      return { rows: [{ id: 'c1', name: 'Ikrom', total_debt: '50000', total_paid: '0', is_linked: true }] } as any;
    }) as any);

    const result = await service.getById('owner-1', 'c1');
    expect(result.is_linked).toBe(true);
  });
});
