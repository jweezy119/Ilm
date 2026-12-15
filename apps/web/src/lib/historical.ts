import type { HistoricalClaim, HistoricalContext } from '@ilm/shared';

/**
 * Display helpers for curated dating.
 *
 * The API returns ranges with a basis and a source; these turn one into the
 * short text a header or a card can show. Era labels come from the caller's
 * translations, so Arabic and Hebrew read naturally.
 */

/** A signed year as display text: negative is BCE, positive is CE. */
export function formatYear(year: number, bce: string, ce: string): string {
  return year < 0 ? `${Math.abs(year)} ${bce}` : `${year} ${ce}`;
}

export function formatRange(claim: HistoricalClaim, bce: string, ce: string): string {
  const start = formatYear(claim.startYear, bce, ce);
  return claim.startYear === claim.endYear ? start : `${start} – ${formatYear(claim.endYear, bce, ce)}`;
}

/**
 * The one claim worth putting in a header: the first composition range, or the
 * first claim when a context has only manuscript entries.
 */
export function primaryDating(context?: HistoricalContext): HistoricalClaim | undefined {
  if (!context) return undefined;
  return context.claims.find((claim) => claim.kind === 'composition') ?? context.claims[0];
}
