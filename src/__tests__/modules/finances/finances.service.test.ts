jest.mock('../../../config/database', () => ({
  query: jest.fn(),
}));

import { query } from '../../../config/database';
import { FinancesService } from '../../../modules/finances/finances.service';

const mockQuery = query as jest.MockedFunction<typeof query>;

describe('FinancesService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('returns owner income, expenses, and net balance for the requested period', async () => {
    mockQuery.mockResolvedValueOnce({
      rows: [{ income: '250000', expenses: '80000' }],
    } as any);

    const service = new FinancesService();
    const result = await service.summary('owner-1', {
      from: '2026-10-01',
      to: '2026-10-31',
    });

    expect(result).toEqual({ income: 250000, expenses: 80000, balance: 170000 });
    expect(mockQuery).toHaveBeenCalledWith(
      expect.stringContaining('FROM owner_cash_entries'),
      ['owner-1', '2026-10-01', '2026-10-31']
    );
    expect(mockQuery.mock.calls[0][0]).toContain('WHERE owner_id = $1');
  });
});