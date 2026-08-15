import { logger } from '../../utils/logger';

export const SUPPORTED_CURRENCIES = ['USD', 'UZS', 'KGS'] as const;
export type SupportedCurrency = (typeof SUPPORTED_CURRENCIES)[number];

const RATES_API = 'https://open.er-api.com/v6/latest/USD';
const LIVE_TTL_MS = 30 * 60 * 1000;
const FALLBACK_TTL_MS = 10 * 60 * 1000;

/**
 * Fallback mid-market rates (per 1 USD) used only when the live API is
 * unreachable, so the converter keeps working offline. Clearly flagged
 * `source: 'fallback'` so the UI can show "taxminiy" when used.
 */
export const FALLBACK_RATES: Record<SupportedCurrency, number> = {
  USD: 1,
  UZS: 12700,
  KGS: 88,
};

export interface CurrencyRates {
  base: string;
  rates: Partial<Record<SupportedCurrency, number>>;
  updatedAt: string;
  source: 'live' | 'fallback';
}

interface CachedRates extends CurrencyRates {
  fetchedAt: number;
}

let cache: CachedRates | null = null;
let inflight: Promise<CachedRates> | null = null;

export function resetCurrencyCache(): void {
  cache = null;
  inflight = null;
}

async function fetchLiveRates(): Promise<CachedRates> {
  const res = await fetch(RATES_API, { signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`Currency API responded ${res.status}`);
  const data: any = await res.json();

  const rates: Partial<Record<SupportedCurrency, number>> = { USD: 1 };
  for (const code of SUPPORTED_CURRENCIES) {
    const value = data?.rates?.[code];
    if (typeof value === 'number' && value > 0) rates[code] = value;
  }

  return {
    base: 'USD',
    rates,
    updatedAt: typeof data?.time_last_update_utc === 'string' ? data.time_last_update_utc : new Date().toISOString(),
    source: 'live',
    fetchedAt: Date.now(),
  };
}

function fallbackRates(): CachedRates {
  return {
    base: 'USD',
    rates: { ...FALLBACK_RATES },
    updatedAt: new Date().toISOString(),
    source: 'fallback',
    fetchedAt: Date.now(),
  };
}

/**
 * Return cached, freshly-fetched, or fallback rates. A single in-flight request
 * is shared between concurrent callers to avoid hammering the upstream API.
 */
export async function getRates(): Promise<CurrencyRates> {
  const now = Date.now();
  if (cache && now - cache.fetchedAt < (cache.source === 'live' ? LIVE_TTL_MS : FALLBACK_TTL_MS)) {
    return cache;
  }

  if (inflight) return inflight;

  inflight = fetchLiveRates()
    .then((rates) => {
      cache = rates;
      return rates;
    })
    .catch((error: any) => {
      logger.warn(`Currency rates fetch failed, using fallback: ${error.message}`);
      if (!cache) {
        cache = fallbackRates();
      } else {
        cache.fetchedAt = Date.now();
      }
      return cache;
    })
    .finally(() => {
      inflight = null;
    });

  return inflight;
}

/**
 * Convert an amount from one supported currency to another using live rates
 * (fallback table when the API is unreachable). Throws a 400 for unsupported
 * or missing currencies.
 */
export async function convertCurrency(
  amount: number,
  from: string,
  to: string
): Promise<{ result: number; rate: number; updatedAt: string; source: 'live' | 'fallback' }> {
  const rates = await getRates();
  const fromRate = rates.rates[from as SupportedCurrency];
  const toRate = rates.rates[to as SupportedCurrency];

  if (!fromRate || !toRate) {
    throw Object.assign(
      new Error(`Qo'llab-quvvatlanmaydigan valyuta: ${from}/${to}. Qo'llab-quvvatlanadi: ${SUPPORTED_CURRENCIES.join(', ')}`),
      { statusCode: 400 }
    );
  }

  const rate = toRate / fromRate;
  const result = amount * rate;

  return { result, rate, updatedAt: rates.updatedAt, source: rates.source };
}
