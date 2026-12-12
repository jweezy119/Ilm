/**
 * Offline Scope Discovery & Honest Fallback Classification (PR f).
 *
 * Inspects device-local storage independently without merging invalidation
 * semantics:
 *   1. `ilm-corpus-v1` Cache Storage (`local-cache.ts`) for cached passages
 *      and chapters previously opened by the reader.
 *   2. OPFS (`ilm-compact-v1.bin`) for the opt-in local compact-canon index
 *      (~12,200 passages across Quran, Gita, Dhammapada, Tao, 1 Enoch).
 */

import { LOCAL_CORPUS_CACHE_NAME } from './local-cache';

export const COMPACT_SCOPE_TEXTS = ['quran', 'gita', 'dhammapada', 'tao', 'enoch'] as const;
const OPFS_COMPACT_FILE = 'ilm-compact-v1.bin';

export interface CachedPassageRef {
  passageKey: string;
  textId: string;
  href: string;
  label: string;
}

export interface OfflineScopeSummary {
  compactIndexInstalled: boolean;
  compactScopeTexts: readonly string[];
  cachedPassages: CachedPassageRef[];
  cachedChapterCount: number;
  cachedTexts: string[];
}

export interface OfflineScopeDeps {
  caches?: {
    open(name: string): Promise<{ keys(): Promise<readonly { url: string }[]> }>;
  };
  storage?: {
    getDirectory?: () => Promise<{
      getFileHandle(name: string, opts?: { create?: boolean }): Promise<{
        getFile?: () => Promise<{ size: number }>;
      }>;
    }>;
  };
}

function formatPassageLabel(passageKey: string): string {
  const parts = passageKey.split(':');
  if (parts.length !== 4) return passageKey;
  const [textId, book, chapter, verse] = parts;
  return `${textId.toUpperCase()} · ${book} ${chapter}:${verse}`;
}

export async function discoverOfflineScope(deps: OfflineScopeDeps = {}): Promise<OfflineScopeSummary> {
  const cachedPassages: CachedPassageRef[] = [];
  const cachedTextSet = new Set<string>();
  let cachedChapterCount = 0;

  const cacheStorage =
    deps.caches ?? (typeof globalThis !== 'undefined' ? (globalThis.caches as OfflineScopeDeps['caches']) : undefined);

  if (cacheStorage) {
    try {
      const cache = await cacheStorage.open(LOCAL_CORPUS_CACHE_NAME);
      const requests = await cache.keys();
      for (const req of requests) {
        let pathname = '';
        try {
          pathname = new URL(req.url).pathname;
        } catch {
          pathname = req.url;
        }

        const passageMatch = pathname.match(/^\/api\/passages\/by-key\/(.+)$/);
        if (passageMatch) {
          const passageKey = decodeURIComponent(passageMatch[1]);
          const textId = passageKey.split(':')[0] || 'unknown';
          cachedTextSet.add(textId);
          cachedPassages.push({
            passageKey,
            textId,
            href: `/passage/${passageKey.split(':').map(encodeURIComponent).join('/')}`,
            label: formatPassageLabel(passageKey),
          });
          continue;
        }

        const chapterMatch = pathname.match(/^\/api\/texts\/([^/]+)\/books\/([^/]+)\/chapters\/(\d+)/);
        if (chapterMatch) {
          cachedChapterCount += 1;
          cachedTextSet.add(decodeURIComponent(chapterMatch[1]));
        }
      }
    } catch {
      // Cache Storage restricted or unavailable.
    }
  }

  let compactIndexInstalled = false;
  const storage =
    deps.storage ??
    (typeof navigator !== 'undefined' ? (navigator.storage as unknown as OfflineScopeDeps['storage']) : undefined);

  if (storage && typeof storage.getDirectory === 'function') {
    try {
      const root = await storage.getDirectory();
      const fh = await root.getFileHandle(OPFS_COMPACT_FILE, { create: false });
      if (typeof fh.getFile === 'function') {
        const file = await fh.getFile();
        compactIndexInstalled = file.size > 0;
      } else {
        compactIndexInstalled = true;
      }
    } catch {
      compactIndexInstalled = false;
    }
  }

  return {
    compactIndexInstalled,
    compactScopeTexts: compactIndexInstalled ? COMPACT_SCOPE_TEXTS : [],
    cachedPassages,
    cachedChapterCount,
    cachedTexts: [...cachedTextSet].sort(),
  };
}

export type SavantFallbackKind = 'budget' | 'rate_limit' | 'cooldown';

/**
 * Classifies a Savant `fallbackReason` into a specific honest UI state so the
 * banner explains *why* deterministic primary-source search is active.
 */
export function classifySavantFallback(reason?: string | null): SavantFallbackKind {
  const text = (reason ?? '').toLowerCase();
  if (/budget|cap|quota|spend|cost|exhaust/.test(text)) return 'budget';
  if (/rate|429|limit|circuit|throttle|too many/.test(text)) return 'rate_limit';
  return 'cooldown';
}
