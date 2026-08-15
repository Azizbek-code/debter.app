jest.mock('../../../config/database', () => ({
  query: jest.fn(),
  transaction: jest.fn(),
}));

jest.mock('../../../utils/hash', () => ({
  hashPassword: jest.fn(),
  comparePassword: jest.fn(),
}));

jest.mock('../../../utils/encryption', () => ({
  encryptNumber: jest.fn((value: number) => `enc:${value}`),
  isEncrypted: jest.fn((value: any) => typeof value === 'string' && value.startsWith('enc:')),
}));

jest.mock('../../../modules/currency/currency.service', () => ({
  getRates: jest.fn(),
}));

import { SettingsService } from '../../../modules/settings/settings.service';
import { query, transaction } from '../../../config/database';
import { getRates } from '../../../modules/currency/currency.service';
import { encryptNumber } from '../../../utils/encryption';

const mockQuery = query as jest.MockedFunction<typeof query>;
const mockTransaction = transaction as jest.MockedFunction<typeof transaction>;
const mockGetRates = getRates as jest.MockedFunction<typeof getRates>;

describe('SettingsService currency auto-conversion', () => {
  let service: SettingsService;
  let lastClient: any;

  beforeEach(() => {
    service = new SettingsService();
    jest.clearAllMocks();

    mockGetRates.mockResolvedValue({
      base: 'USD',
      rates: { USD: 1, UZS: 12700, KGS: 88 },
      updatedAt: 'now',
      source: 'live',
    });

    mockTransaction.mockImplementation(async (callback: any) => {
      lastClient = { query: jest.fn().mockResolvedValue({ rows: [] }) };
      await callback(lastClient);
    });
  });

  it('does not convert when currency is unchanged', async () => {
    mockQuery.mockImplementation((async (sql: string) => {
      if (String(sql).includes('SELECT currency')) {
        return { rows: [{ currency: 'UZS' }] } as any;
      }
      if (String(sql).includes('UPDATE profiles')) {
        return { rows: [{ id: 'u1', currency: 'UZS' }] } as any;
      }
      return { rows: [] } as any;
    }) as any);

    const result = await service.updatePreferences('u1', { currency: 'UZS', language: 'ru' });

    expect(mockTransaction).not.toHaveBeenCalled();
    expect(result.currency).toBe('UZS');
    expect(result.converted).toBeNull();
  });

  it('converts all amounts when currency changes', async () => {
    mockQuery.mockImplementation((async (sql: string) => {
      if (String(sql).includes('SELECT currency')) {
        return { rows: [{ currency: 'UZS' }] } as any;
      }
      if (String(sql).includes('UPDATE profiles')) {
        return { rows: [{ id: 'u1', currency: 'KGS' }] } as any;
      }
      return { rows: [] } as any;
    }) as any);

    const result = await service.updatePreferences('u1', { currency: 'KGS' });

    expect(mockTransaction).toHaveBeenCalledTimes(1);
    expect(result.converted).toEqual({ from: 'UZS', to: 'KGS', rate: 88 / 12700 });
  });

  it('re-encrypts encrypted transaction amounts and converts plaintext ones', async () => {
    mockQuery.mockImplementation((async (sql: string) => {
      if (String(sql).includes('SELECT currency')) {
        return { rows: [{ currency: 'UZS' }] } as any;
      }
      if (String(sql).includes('UPDATE profiles')) {
        return { rows: [{ id: 'u1', currency: 'KGS' }] } as any;
      }
      return { rows: [] } as any;
    }) as any);

    lastClient = {
      query: jest.fn((sql: string) => {
        if (String(sql).includes('SELECT id, amount, amount_encrypted')) {
          return Promise.resolve({
            rows: [
              { id: 't1', amount: '100000', amount_encrypted: 'enc:100000' },
              { id: 't2', amount: '200000', amount_encrypted: null },
            ],
          });
        }
        return Promise.resolve({ rows: [] });
      }),
    };
    mockTransaction.mockImplementation(async (callback: any) => {
      await callback(lastClient);
    });

    await service.updatePreferences('u1', { currency: 'KGS' });

    const updateCalls = (lastClient.query as jest.Mock).mock.calls;
    const txUpdates = updateCalls.filter((call: any) => String(call[0]).includes('UPDATE transactions'));
    expect(txUpdates).toHaveLength(2);

    expect(txUpdates[0][1][0]).toBeGreaterThan(0);
    expect(txUpdates[0][1][1]).toBe(`enc:${txUpdates[0][1][0]}`);
    expect(encryptNumber).toHaveBeenCalled();

    const contractUpdate = updateCalls.find((call: any) =>
      String(call[0]).includes('UPDATE installment_contracts')
    );
    expect(contractUpdate).toBeDefined();
    expect(String(contractUpdate[0])).toContain('ROUND(original_price * 0.0069');

    const insightUpdate = updateCalls.find((call: any) =>
      String(call[0]).includes('UPDATE customer_insights')
    );
    expect(insightUpdate).toBeDefined();
  });

  it('throws 400 for unsupported target currency and skips conversion', async () => {
    mockGetRates.mockResolvedValue({
      base: 'USD',
      rates: { USD: 1, UZS: 12700, KGS: 88 },
      updatedAt: 'now',
      source: 'live',
    });
    mockQuery.mockImplementation((async (sql: string) => {
      if (String(sql).includes('SELECT currency')) {
        return { rows: [{ currency: 'UZS' }] } as any;
      }
      return { rows: [] } as any;
    }) as any);

    await expect(service.updatePreferences('u1', { currency: 'BTC' })).rejects.toMatchObject({
      statusCode: 400,
    });
    expect(mockTransaction).not.toHaveBeenCalled();
  });
});
