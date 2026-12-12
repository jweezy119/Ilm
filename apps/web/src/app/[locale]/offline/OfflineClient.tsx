'use client';

import { useEffect, useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { Database, RefreshCw, Search, Wifi, WifiOff } from 'lucide-react';
import type { SearchResponse, TextId } from '@ilm/shared';
import { useOnlineStatus } from '@/lib/use-online-status';
import { COMPACT_SCOPE_TEXTS, discoverOfflineScope, type OfflineScopeSummary } from '@/lib/offline-scope';
import { getTextLabel } from '@/lib/utils';

export function OfflineClient() {
  const t = useTranslations('offline');
  const online = useOnlineStatus();
  const [scope, setScope] = useState<OfflineScopeSummary | null>(null);
  const [filterText, setFilterText] = useState('');
  const [localQuery, setLocalQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [localResult, setLocalResult] = useState<SearchResponse | null>(null);

  useEffect(() => {
    let active = true;
    void discoverOfflineScope().then((summary) => {
      if (active) setScope(summary);
    });
    return () => {
      active = false;
    };
  }, []);

  const filteredPassages = useMemo(() => {
    if (!scope) return [];
    const q = filterText.trim().toLowerCase();
    if (!q) return scope.cachedPassages.slice(0, 25);
    return scope.cachedPassages
      .filter((p) => p.label.toLowerCase().includes(q) || p.passageKey.toLowerCase().includes(q))
      .slice(0, 25);
  }, [scope, filterText]);

  const runOfflineSearch = async (term: string) => {
    const trimmed = term.trim();
    if (trimmed.length < 2) return;
    setSearching(true);
    try {
      const mod = await import('@/lib/local-sqlite');
      const res = await mod.tryLocalCompactSearch(
        trimmed,
        [...COMPACT_SCOPE_TEXTS] as TextId[],
        20,
        { optInOverride: true },
        true
      );
      setLocalResult(res);
    } finally {
      setSearching(false);
    }
  };

  return (
    <div className="mt-6 max-w-2xl space-y-5">
      {/* Live connection status pill */}
      <div
        role="status"
        aria-live="polite"
        className={
          online
            ? 'flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-status-ok-border bg-status-ok-bg p-4 text-sm text-status-ok-fg'
            : 'flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-status-warn-border bg-status-warn-bg p-4 text-sm text-status-warn-fg'
        }
      >
        <span className="inline-flex items-center gap-2 font-medium">
          {online ? <Wifi className="h-4 w-4 shrink-0" aria-hidden /> : <WifiOff className="h-4 w-4 shrink-0" aria-hidden />}
          {online ? t('statusOnline') : t('statusOffline')}
        </span>
        {online ? (
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="btn btn-secondary text-xs"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden />
            {t('reloadNow')}
          </button>
        ) : null}
      </div>

      {/* Locally available scope summary */}
      <section className="rounded-2xl border border-line bg-panel/60 p-5">
        <div className="flex items-center gap-2">
          <Database className="h-4 w-4 text-accent" aria-hidden />
          <h2 className="text-sm font-semibold text-fg">{t('scopeTitle')}</h2>
        </div>

        {!scope ? (
          <p className="mt-2 text-xs text-fg-muted">{t('scopeScanning')}</p>
        ) : (
          <div className="mt-3 space-y-4">
            <div className="flex flex-wrap gap-2 text-xs">
              <span className="rounded-full border border-line bg-bg px-3 py-1 font-mono tabular-nums text-fg-muted">
                {t('cachedPassagesCount', { count: scope.cachedPassages.length })}
              </span>
              <span className="rounded-full border border-line bg-bg px-3 py-1 font-mono tabular-nums text-fg-muted">
                {t('cachedChaptersCount', { count: scope.cachedChapterCount })}
              </span>
              <span className="rounded-full border border-line bg-bg px-3 py-1 text-fg-muted">
                {scope.compactIndexInstalled ? t('compactInstalled') : t('compactNotInstalled')}
              </span>
            </div>

            {scope.compactIndexInstalled ? (
              <div className="space-y-3 rounded-xl border border-line bg-bg/80 p-4">
                <p className="text-xs text-fg-muted">
                  {t('compactScopeNames', {
                    texts: scope.compactScopeTexts.map((id) => getTextLabel(id as TextId)).join(' · '),
                  })}
                </p>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void runOfflineSearch(localQuery);
                  }}
                  className="flex gap-2"
                >
                  <div className="relative flex-1">
                    <Search className="pointer-events-none absolute inset-y-0 start-3 my-auto h-4 w-4 text-fg-faint" aria-hidden />
                    <input
                      value={localQuery}
                      onChange={(e) => setLocalQuery(e.target.value)}
                      placeholder={t('localSearchPlaceholder')}
                      aria-label={t('localSearchPlaceholder')}
                      className="h-10 w-full rounded-xl border border-line bg-panel ps-9 pe-3 text-sm text-fg outline-none focus:border-accent"
                    />
                  </div>
                  <button type="submit" disabled={searching || localQuery.trim().length < 2} className="btn btn-primary h-10 px-4 text-xs">
                    {t('localSearchButton')}
                  </button>
                </form>

                {localResult ? (
                  <div className="space-y-2 pt-2">
                    <p className="font-mono text-xs tabular-nums text-fg-faint">
                      {t('localSearchCount', { count: localResult.results.length, ms: localResult.tookMs })}
                    </p>
                    <ul className="space-y-2">
                      {localResult.results.slice(0, 10).map((hit) => (
                        <li key={hit.passage.passageKey} className="rounded-lg border border-line-soft bg-panel/60 p-3 text-xs">
                          <div className="flex items-center justify-between gap-2 font-medium">
                            <Link
                              href={`/passage/${hit.passage.passageKey.split(':').map(encodeURIComponent).join('/')}`}
                              className="text-accent hover:underline"
                            >
                              {hit.passage.book} {hit.passage.chapter}:{hit.passage.verse}
                            </Link>
                            <span className="font-mono tabular-nums text-fg-faint">
                              {Math.round(hit.score * 100)}%
                            </span>
                          </div>
                          <p className="mt-1 text-fg-muted">{hit.passage.translation.slice(0, 220)}</p>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </div>
            ) : (
              <p className="text-xs leading-relaxed text-fg-muted">
                {t('compactHint')}{' '}
                <Link href="/settings" className="font-medium text-accent underline underline-offset-2">
                  {t('openSettings')}
                </Link>
              </p>
            )}

            {scope.cachedPassages.length > 0 ? (
              <div className="space-y-2.5 border-t border-line-soft pt-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-xs font-medium uppercase tracking-wider text-fg-faint">
                    {t('cachedPassagesHeading')}
                  </h3>
                  <input
                    value={filterText}
                    onChange={(e) => setFilterText(e.target.value)}
                    placeholder={t('filterCachedPlaceholder')}
                    aria-label={t('filterCachedPlaceholder')}
                    className="h-8 rounded-lg border border-line bg-bg px-2.5 text-xs text-fg outline-none focus:border-accent"
                  />
                </div>
                <ul className="grid gap-1.5 sm:grid-cols-2">
                  {filteredPassages.map((p) => (
                    <li key={p.passageKey}>
                      <Link
                        href={p.href}
                        className="block rounded-lg border border-line-soft bg-bg/70 px-3 py-2 text-xs font-medium text-fg transition-colors hover:border-accent/50 hover:text-accent"
                      >
                        {p.label}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        )}
      </section>
    </div>
  );
}
