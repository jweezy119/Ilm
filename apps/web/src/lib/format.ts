/**
 * Locale-aware number, percentage, and currency formatting for EN, AR, and HE.
 *
 * Keeps decimal separators, grouping, and currency symbol placement accurate
 * per locale while preserving tabular alignment (`tabular-nums`).
 */

function normalizeLocale(locale: string): string {
  if (locale === 'ar') return 'ar-EG';
  if (locale === 'he') return 'he-IL';
  return 'en-US';
}

export function formatCount(value: number, locale: string): string {
  return new Intl.NumberFormat(normalizeLocale(locale), {
    maximumFractionDigits: 0,
  }).format(value);
}

export function formatPercent(ratio: number, locale: string, decimals = 1): string {
  const clamped = Math.min(1, Math.max(0, ratio));
  return new Intl.NumberFormat(normalizeLocale(locale), {
    style: 'percent',
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(clamped);
}

export function formatCostUsd(amountUsd: number, locale: string): string {
  const safe = Math.max(0, amountUsd);
  const digits = safe > 0 && safe < 0.01 ? 4 : 3;
  return new Intl.NumberFormat(normalizeLocale(locale), {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(safe);
}
