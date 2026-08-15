/**
 * Currency-aware amount formatting shared by all bot/digest surfaces.
 * UZS  → "1 234 567 so'm"
 * KGS  → "1 234 567 som"
 * USD  → "$1 234.5" (keeps fractional dollars)
 * Anything else falls back to "so'm".
 */
export function formatMoney(amount: number, currency: string = 'UZS'): string {
  if (!Number.isFinite(amount)) amount = 0;

  if (currency === 'USD') {
    return '$' + amount.toLocaleString('en-US', { maximumFractionDigits: 2 });
  }

  const unit = currency === 'KGS' ? 'som' : "so'm";
  const n = Math.round(amount)
    .toLocaleString('ru-RU')
    .replace(/[\u00A0\u202F]/g, ' ');
  return `${n} ${unit}`;
}
