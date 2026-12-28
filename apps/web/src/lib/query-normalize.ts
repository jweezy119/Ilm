/**
 * Client cache-key normalisation (conservative mirror of the server's).
 *
 * Cache keys only — never used for display or for the term sent to the API.
 * Case/whitespace fold plus Latin/Greek diacritic stripping (combining marks
 * U+0300–U+036F, the same range the local worker strips). Arabic/Hebrew
 * vocalisation folding stays server-side (the canonical implementation);
 * missing a client hit there is a missed optimisation, never a wrong result,
 * because keys are also partitioned by manifest fingerprint.
 * Indic combining marks and CJK are never touched.
 */
export function normalizeQueryKey(query: string): string {
  return query
    .normalize('NFKD')
    .replace(/[\s ]+/g, ' ')
    .trim()
    .toLowerCase()
    .replace(/[̀-ͯ]/g, '');
}
