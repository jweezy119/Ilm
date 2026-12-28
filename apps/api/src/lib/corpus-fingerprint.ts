/**
 * The current corpus manifest fingerprint, shared without a circular import.
 *
 * `/api/texts` computes it from corpus counts (see routes/passages.ts); search
 * caches only need to *read* the last value to partition their keys, so a
 * re-ingest (new fingerprint) never serves stale results and a restart before
 * the first manifest build falls back to 'unknown' (keys still valid, just
 * unpartitioned until the manifest lands).
 */
let currentFingerprint = 'unknown';

export function setManifestFingerprint(fingerprint: string | null | undefined): void {
  if (fingerprint && fingerprint.trim()) currentFingerprint = fingerprint.trim();
}

export function getManifestFingerprint(): string {
  return currentFingerprint;
}

/** Test seam. */
export function resetManifestFingerprint(): void {
  currentFingerprint = 'unknown';
}
