jest.mock('../../config/database', () => ({
  pool: { query: jest.fn() },
}));
jest.mock('../../utils/hash', () => ({
  hashPassword: jest.fn().mockResolvedValue('hashed-pass'),
}));

import { ensureAdmin } from '../../db/seed-admin';
import { pool } from '../../config/database';
import { hashPassword } from '../../utils/hash';

const mockPool = pool as any;

describe('ensureAdmin', () => {
  beforeEach(() => jest.clearAllMocks());

  it('creates an admin profile when the email does not exist', async () => {
    mockPool.query.mockResolvedValueOnce({ rows: [] } as any);
    mockPool.query.mockResolvedValueOnce({ rows: [] } as any);

    await ensureAdmin();

    expect(hashPassword).toHaveBeenCalled();
    expect(mockPool.query).toHaveBeenCalledTimes(2);
    const insertCall = mockPool.query.mock.calls[1];
    expect(insertCall[0]).toContain('INSERT INTO profiles');
    expect(insertCall[0]).toContain('admin');
  });

  it('updates role to admin when the email already exists', async () => {
    mockPool.query.mockResolvedValueOnce({ rows: [{ id: '1' }] } as any);
    mockPool.query.mockResolvedValueOnce({ rows: [] } as any);

    await ensureAdmin();

    expect(hashPassword).not.toHaveBeenCalled();
    expect(mockPool.query.mock.calls[1][0]).toContain('UPDATE profiles');
    expect(mockPool.query.mock.calls[1][1]).toEqual(['admin', 'elemahunovbahrombek@gmail.com']);
  });
});
