/**
 * Lightweight server-side API fetcher for SSR `generateMetadata` and `opengraph-image.tsx`.
 *
 * Uses a strict 1500ms timeout and returns `null` on any network/API error so
 * metadata generation never stalls page paint or breaks static builds.
 */

import { cache } from 'react';
import type {
  CrossExaminationResponse,
  Figure,
  Passage,
  SearchResponse,
  ThemeComparison,
  Topic,
  WeighResponse,
} from '@ilm/shared';

const INTERNAL_API = (process.env.NEXT_INTERNAL_API_URL || 'http://localhost:4000').replace(/\/+$/, '');
const SSR_TIMEOUT_MS = 1500;

/** Gateway statuses a rolling deploy briefly returns while the API moves. */
const RETRYABLE_STATUS = new Set([502, 503, 504]);

/**
 * One short retry for the deploy window.
 *
 * The API restarts machine by machine, and during the move the web server can
 * see a DNS miss or a gateway status for a second or two. Giving up immediately
 * renders the page as if the passage did not exist, which is worse than waiting
 * 200ms. The caller's AbortSignal still bounds the whole attempt.
 */
async function fetchWithRetry(url: string, init: RequestInit, attempts = 2): Promise<Response> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      const response = await fetch(url, init);
      if (!RETRYABLE_STATUS.has(response.status) || attempt >= attempts) return response;
      await response.body?.cancel().catch(() => undefined);
    } catch (error) {
      if (attempt >= attempts) throw error;
    }
    await new Promise((resolve) => setTimeout(resolve, 200 * attempt));
  }
}

async function fetchJson<T>(path: string): Promise<T | null> {
  try {
    const res = await fetchWithRetry(`${INTERNAL_API}${path}`, {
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

export const fetchPassageForMeta = cache(async (passageKey: string): Promise<Passage | null> => {
  if (!passageKey) return null;
  return fetchJson<Passage>(`/api/passages/by-key/${encodeURIComponent(passageKey)}`);
});

export const fetchFigureForMeta = cache(async (slug: string): Promise<Figure | null> => {
  if (!slug) return null;
  return fetchJson<Figure>(`/api/figures/${encodeURIComponent(slug)}`);
});

export const fetchTopicsForMeta = cache(async (): Promise<Topic[] | null> => {
  const data = await fetchJson<{ topics?: Topic[] }>('/api/topics');
  return Array.isArray(data?.topics) ? data.topics : null;
});

export const fetchThemeComparisonForMeta = cache(
  async (theme: string, bar = 0.2): Promise<ThemeComparison | null> => {
    if (!theme) return null;
    return fetchJson<ThemeComparison>(
      `/api/themes/${encodeURIComponent(theme)}/compare?bar=${bar}`
    );
  }
);

export async function fetchCrossExamineForMeta(query: string): Promise<CrossExaminationResponse | null> {
  const q = query.trim();
  if (!q) return null;
  try {
    const res = await fetchWithRetry(`${INTERNAL_API}/api/cross-examine?q=${encodeURIComponent(q)}`, {
      signal: AbortSignal.timeout(3500),
      next: { revalidate: 3600 },
    });
    if (!res.ok) return null;
    const envelope = (await res.json()) as { success?: boolean; data?: CrossExaminationResponse };
    return envelope?.success && envelope.data ? envelope.data : null;
  } catch {
    return null;
  }
}

/**
 * Search for an embed.
 *
 * Semantic re-ranking is off on purpose: an iframe can be loaded many times
 * and there is no reader waiting on an intent judgement, so the widget shows
 * literal matches (and says so) rather than spending a judge call per load.
 */
export async function fetchSearchForMeta(query: string, texts?: string[]): Promise<SearchResponse | null> {
  const q = query.trim();
  if (!q) return null;
  try {
    const res = await fetchWithRetry(`${INTERNAL_API}/api/search`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        query: q,
        limit: 5,
        offset: 0,
        semantic: false,
        expand: false,
        ...(texts && texts.length > 0 ? { filters: { texts } } : {}),
      }),
      signal: AbortSignal.timeout(3500),
      next: { revalidate: 3600 },
    });
    if (!res.ok) return null;
    const envelope = (await res.json()) as { success?: boolean; data?: SearchResponse };
    return envelope?.success && envelope.data ? envelope.data : null;
  } catch {
    return null;
  }
}

export async function fetchWeighForMeta(input: string, texts?: string[]): Promise<WeighResponse | null> {
  const q = input.trim();
  if (!q) return null;
  try {
    const res = await fetchWithRetry(`${INTERNAL_API}/api/weigh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ input: q, limit: 2, ...(texts && texts.length > 0 ? { texts } : {}) }),
      signal: AbortSignal.timeout(3500),
      // The card for one input is stable enough to reuse for an hour, and this
      // is what keeps a crawler hitting a shared link from spending a judge call
      // on every fetch.
      next: { revalidate: 3600 },
    });
    if (!res.ok) return null;
    const envelope = (await res.json()) as { success?: boolean; data?: WeighResponse };
    return envelope?.success && envelope.data ? envelope.data : null;
  } catch {
    return null;
  }
}

export async function fetchPassagesBatchForMeta(keys: string[]): Promise<Passage[]> {
  if (keys.length === 0) return [];
  try {
    const res = await fetchWithRetry(`${INTERNAL_API}/api/passages/batch`, {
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
