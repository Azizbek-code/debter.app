import { convertCurrency, getRates, FALLBACK_RATES, resetCurrencyCache } from '../../../modules/currency/currency.service';

describe('currency.service', () => {
  beforeEach(() => {
    resetCurrencyCache();
    jest.restoreAllMocks();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('convertCurrency', () => {
    it('converts between supported currencies using live rates', async () => {
      jest.spyOn(global, 'fetch').mockResolvedValue({
        ok: true,
        json: async () => ({
          time_last_update_utc: 'Sat, 15 Aug 2026 00:00:00 UTC',
          rates: { USD: 1, UZS: 12700, KGS: 88 },
        }),
      } as any);

      const res = await convertCurrency(50, 'KGS', 'UZS');
      expect(res.source).toBe('live');
      expect(res.result).toBeCloseTo(50 * (12700 / 88), 6);
      expect(res.rate).toBeCloseTo(12700 / 88, 6);
    });

    it('uses fallback rates when the live API is unreachable', async () => {
      jest.spyOn(global, 'fetch').mockRejectedValue(new Error('network down'));

      const res = await convertCurrency(1000, 'UZS', 'KGS');
      expect(res.source).toBe('fallback');
      expect(res.result).toBeCloseTo(1000 * (FALLBACK_RATES.KGS / FALLBACK_RATES.UZS), 6);
    });

    it('throws 400 for an unsupported currency', async () => {
      jest.spyOn(global, 'fetch').mockRejectedValue(new Error('network down'));

      await expect(convertCurrency(10, 'EUR', 'UZS')).rejects.toMatchObject({ statusCode: 400 });
    });

    it('returns cached rates without a second fetch', async () => {
      const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValue({
        ok: true,
        json: async () => ({ rates: { USD: 1, UZS: 12700, KGS: 88 } }),
      } as any);

      await getRates();
      await getRates();
      expect(fetchSpy).toHaveBeenCalledTimes(1);
    });
  });
});
