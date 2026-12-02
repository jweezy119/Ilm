/**
 * Lightweight server-side API fetcher for SSR `generateMetadata` and `opengraph-image.tsx`.
 *
 * Uses a strict 1500ms timeout and returns `null` on any network/API error so
 * metadata generation never stalls page paint or breaks static builds.
 */

import type { Passage } from '@ilm/shared';

const INTERNAL_API = (process.env.NEXT_INTERNAL_API_URL || 'http://localhost:4000').replace(/\/+$/, '');
const SSR_TIMEOUT_MS = 1500;

async function fetchJson<T>(path: string): Promise<T | null> {
  try {
    const res = await fetch(`${INTERNAL_API}${path}`, {
      signal: AbortSignal.timeout(SSR_TIMEOUT_MS),
      next: { revalidate: 3600 },
    });
    if (!res.ok) return null;
    const envelope = (await res.json()) as { success?: boolean; data?: T };
    return envelope?.success && envelope.data ? envelope.data : null;
  } catch {
    return null;
  }
}

export async function fetchPassageForMeta(passageKey: string): Promise<Passage | null> {
  if (!passageKey) return null;
  return fetchJson<Passage>(`/api/passages/by-key/${encodeURIComponent(passageKey)}`);
}

export async function fetchPassagesBatchForMeta(keys: string[]): Promise<Passage[]> {
  if (keys.length === 0) return [];
  try {
    const res = await fetch(`${INTERNAL_API}/api/passages/batch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ keys: keys.slice(0, 8) }),
      signal: AbortSignal.timeout(SSR_TIMEOUT_MS),
      next: { revalidate: 3600 },
    });
    if (!res.ok) return [];
    const envelope = (await res.json()) as { success?: boolean; data?: { passages?: Passage[] } };
    return envelope?.success && Array.isArray(envelope.data?.passages) ? envelope.data.passages : [];
  } catch {
    return [];
  }
}
