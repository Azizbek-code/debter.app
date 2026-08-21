jest.mock('../../../config/database', () => ({
  query: jest.fn(),
  transaction: jest.fn(),
  pool: { query: jest.fn() },
}));

jest.mock('../../../utils/encryption', () => ({
  encrypt: jest.fn(),
  decrypt: jest.fn((value: string) => value),
  isEncrypted: jest.fn(() => false),
}));

jest.mock('../../../utils/logger', () => ({
  logger: { info: jest.fn(), error: jest.fn(), warn: jest.fn() },
}));

jest.mock('../../../modules/notifications/notifications.service', () => ({
  NotificationsService: jest.fn().mockImplementation(() => ({
    sendPushNotification: jest.fn(),
  })),
}));

import * as debtorService from '../../../modules/debtor-portal/debtor.service';
import { pool, transaction } from '../../../config/database';
import { decrypt, isEncrypted } from '../../../utils/encryption';

const mockPoolQuery = (pool.query as unknown) as jest.Mock;
const mockTransaction = transaction as jest.Mock;

describe('debtorService.generateAccessToken', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('creates a 32-char hex token with the default 180-day expiry', async () => {
    mockPoolQuery
      .mockResolvedValueOnce({ rows: [{ id: 'c1' }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({
        rows: [{ id: 't1', token: 'a'.repeat(32), expires_at: '2026-01-01' }],
      });

    const result = await debtorService.generateAccessToken('owner-1', 'c1');

    expect(result.token).toMatch(/^[a-f0-9]{32}$/);
    expect(result.token).toHaveLength(32);
    expect(mockPoolQuery).toHaveBeenCalledTimes(3);
  });

  it('reuses an active token instead of invalidating prior links for the same customer', async () => {
    const existingToken = 'b'.repeat(32);
    mockPoolQuery
      .mockResolvedValueOnce({ rows: [{ id: 'c1' }] })
      .mockResolvedValueOnce({
        rows: [{ id: 't-old', customer_id: 'c1', owner_id: 'owner-1', token: existingToken, phone: null, is_active: true, expires_at: new Date(Date.now() + 86400000) }],
      });

    const result = await debtorService.generateAccessToken('owner-1', 'c1');

    expect(result.token).toBe(existingToken);
    expect(mockPoolQuery).toHaveBeenCalledTimes(2);
  });

  it('uses a 7-day expiry when requested', async () => {
    const now = Date.now();
    mockPoolQuery
      .mockResolvedValueOnce({ rows: [{ id: 'c1' }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({
        rows: [{ id: 't1', token: 'b'.repeat(32), expires_at: new Date(now + 7 * 24 * 3600 * 1000) }],
      });

    await debtorService.generateAccessToken('owner-1', 'c1', undefined, 7);

    const insertCall = mockPoolQuery.mock.calls[2];
    expect(insertCall[0]).toContain('INSERT INTO debtor_access_tokens');
    const expiresAt = insertCall[1][4] as Date;
    const diffDays = Math.round((expiresAt.getTime() - now) / (24 * 3600 * 1000));
    expect(diffDays).toBe(7);
  });

  it('throws when the customer is not found or not owned', async () => {
    mockPoolQuery.mockResolvedValueOnce({ rows: [] });

    await expect(
      debtorService.generateAccessToken('owner-1', 'missing')
    ).rejects.toThrow('Mijoz topilmadi yoki sizga tegishli emas');
  });
});

describe('debtorService.renderReceiptHtml', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('returns null when the customer is not found', async () => {
    mockPoolQuery.mockResolvedValueOnce({ rows: [] });

    const html = await debtorService.renderReceiptHtml('owner-1', 'missing');
    expect(html).toBeNull();
  });

  it('renders a receipt with shop, customer, total and brand footer', async () => {
    (isEncrypted as jest.Mock).mockReturnValue(false);
    (decrypt as jest.Mock).mockImplementation((value: string) => value);

    mockPoolQuery
      .mockResolvedValueOnce({
        rows: [{
          name: 'Ali & Co',
          phone: '+998900000000',
          phone_encrypted: null,
          owner_name: 'Aziz',
          business_name: 'Aziz Do\'kon',
          owner_phone: '+998901111111',
        }],
      })
      .mockResolvedValueOnce({
        rows: [
          { amount: '1000000', type: 'debt', description: 'yashil go\'sht', created_at: '2026-08-01' },
          { amount: '200000', type: 'payment', description: null, created_at: '2026-08-02' },
        ],
      });

    const html = (await debtorService.renderReceiptHtml('owner-1', 'c1')) as string;

    expect(html).toContain('<!DOCTYPE html>');
    expect(html).toContain('Aziz Do\'kon');
    expect(html).toContain('Ali &amp; Co');
    expect(html).toContain(`800\u00A0000`);
    expect(html).toContain('Holati: Nasiya');
    expect(html).toContain('Powered by <span style="color:#E74C3C;">Debter AI</span>');
    expect(html).not.toContain('>Ali & Co<');
  });
});
