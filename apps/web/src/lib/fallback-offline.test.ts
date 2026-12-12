import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { classifySavantFallback, COMPACT_SCOPE_TEXTS, discoverOfflineScope } from './offline-scope';

const WEB_ROOT = join(__dirname, '../..');

describe('Honest fallback states & offline scope discovery (PR f)', () => {
  it('classifies Savant fallback reasons into budget, rate_limit, or cooldown', () => {
    expect(classifySavantFallback('Daily spend cap reached ($1.00)')).toBe('budget');
    expect(classifySavantFallback('Budget exhausted for today')).toBe('budget');
    expect(classifySavantFallback('HTTP 429 rate limit exceeded')).toBe('rate_limit');
    expect(classifySavantFallback('Circuit breaker open')).toBe('rate_limit');
    expect(classifySavantFallback('Savant timeout — using deterministic index')).toBe('cooldown');
    expect(classifySavantFallback(undefined)).toBe('cooldown');
  });

  it('discovers cached passages, chapters, and installed OPFS compact canon independently', async () => {
    const scope = await discoverOfflineScope({
      caches: {
        open: async () => ({
          keys: async () => [
            { url: 'https://ilm-web.fly.dev/api/passages/by-key/quran%3A2%3A1%3A255' },
            { url: 'https://ilm-web.fly.dev/api/passages/by-key/tao%3Atao-te-ching%3A56%3A1' },
            { url: 'https://ilm-web.fly.dev/api/texts/nt/books/john/chapters/1' },
          ],
        }),
      },
      storage: {
        getDirectory: async () => ({
          getFileHandle: async () => ({
            getFile: async () => ({ size: 1_850_000 }),
          }),
        }),
      },
    });

    expect(scope.compactIndexInstalled).toBe(true);
    expect(scope.compactScopeTexts).toEqual(COMPACT_SCOPE_TEXTS);
    expect(scope.cachedPassages.map((p) => p.passageKey)).toEqual([
      'quran:2:1:255',
      'tao:tao-te-ching:56:1',
    ]);
    expect(scope.cachedChapterCount).toBe(1);
    expect(scope.cachedTexts).toEqual(['nt', 'quran', 'tao']);
  });

  it('degrades cleanly when Cache Storage and OPFS are empty or unavailable', async () => {
    const scope = await discoverOfflineScope({
      caches: {
        open: async () => ({ keys: async () => [] }),
      },
      storage: {
        getDirectory: async () => {
          throw new Error('OPFS unavailable');
        },
      },
    });

    expect(scope.compactIndexInstalled).toBe(false);
    expect(scope.compactScopeTexts).toEqual([]);
    expect(scope.cachedPassages).toEqual([]);
    expect(scope.cachedChapterCount).toBe(0);
    expect(scope.cachedTexts).toEqual([]);
  });

  it('ships complete EN, AR, and HE localization for all fallback and offline scope keys', () => {
    const offlineKeys = [
      'statusOnline',
      'statusOffline',
      'reloadNow',
      'scopeTitle',
      'scopeScanning',
      'cachedPassagesCount',
      'cachedChaptersCount',
      'compactInstalled',
      'compactNotInstalled',
      'compactScopeNames',
      'localSearchPlaceholder',
      'localSearchButton',
      'localSearchCount',
      'compactHint',
      'openSettings',
      'cachedPassagesHeading',
      'filterCachedPlaceholder',
    ];
    const savantKeys = [
      'coolingDownBanner',
      'fallbackBudgetBanner',
      'fallbackRateLimitBanner',
      'offlineBanner',
      'openOfflineScope',
    ];
    const verifyKeys = ['offlineBanner', 'openOfflineScope'];

    for (const loc of ['en', 'ar', 'he']) {
      const json = JSON.parse(readFileSync(join(WEB_ROOT, `messages/${loc}.json`), 'utf8')) as {
        offline: Record<string, string>;
        savant: Record<string, string>;
        verify: Record<string, string>;
      };
      for (const k of offlineKeys) {
        expect(json.offline[k]?.trim().length, `${loc}.offline.${k}`).toBeGreaterThan(0);
      }
      for (const k of savantKeys) {
        expect(json.savant[k]?.trim().length, `${loc}.savant.${k}`).toBeGreaterThan(0);
      }
      for (const k of verifyKeys) {
        expect(json.verify[k]?.trim().length, `${loc}.verify.${k}`).toBeGreaterThan(0);
      }
    }
  });

  it('keeps offline/page.tsx as a Server Component shell and lazy-imports local-sqlite in OfflineClient', () => {
    const pageSrc = readFileSync(join(WEB_ROOT, 'src/app/[locale]/offline/page.tsx'), 'utf8');
    const clientSrc = readFileSync(join(WEB_ROOT, 'src/app/[locale]/offline/OfflineClient.tsx'), 'utf8');

    expect(pageSrc).not.toMatch(/^\s*['"]use client['"]/m);
    expect(clientSrc).toContain("import('@/lib/local-sqlite')");
    expect(clientSrc).not.toMatch(/^import\s+.*from\s+['"]@\/lib\/local-sqlite['"]/m);
  });
});
