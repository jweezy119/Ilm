'use client';

import { Suspense, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { Link, useRouter } from '@/i18n/navigation';
import { ArrowLeftRight, ArrowRight, Scale, Users } from 'lucide-react';
import type { Figure, FigureSummary, TextId } from '@ilm/shared';
import { api } from '@/lib/api';
import { Page, PageHeader, Empty } from '@/components/Shell';
import { PrintHandoutButton } from '@/components/PrintHandoutButton';
import { getTextChipClass, getTextLabel } from '@/lib/utils';

const CORPUS_ORDER: TextId[] = ['torah', 'ot', 'talmud', 'nt', 'enoch', 'quran', 'gita', 'dhammapada', 'tao'];

function FigureCompareInner() {
  const t = useTranslations('figuresCompare');
  const router = useRouter();
  const params = useSearchParams();

  const slugA = (params.get('a') ?? 'moses').trim().toLowerCase() || 'moses';
  const slugB = (params.get('b') ?? 'abraham').trim().toLowerCase() || 'abraham';

  const [allFigures, setAllFigures] = useState<FigureSummary[]>([]);
  const [figA, setFigA] = useState<Figure | null>(null);
  const [figB, setFigB] = useState<Figure | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void api
      .figures()
      .then((res) => {
        if (!cancelled) setAllFigures(res.figures);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    Promise.all([api.figure(slugA), api.figure(slugB)])
      .then(([a, b]) => {
        if (cancelled) return;
        setFigA(a);
        setFigB(b);
      })
      .catch((caught) => {
        if (!cancelled) {
          setError(caught instanceof Error ? caught.message : t('loadError'));
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [slugA, slugB, t]);

  const setPair = (nextA: string, nextB: string) => {
    router.push(`/figures/compare?a=${encodeURIComponent(nextA)}&b=${encodeURIComponent(nextB)}`, {
      scroll: false,
    });
  };

  const rows = useMemo(() => {
    if (!figA || !figB) return [];
    const mapA = new Map(figA.corpora.map((c) => [c.textId, c]));
    const mapB = new Map(figB.corpora.map((c) => [c.textId, c]));
    const present = new Set<TextId>([...mapA.keys(), ...mapB.keys()]);
    const ordered = [
      ...CORPUS_ORDER.filter((id) => present.has(id)),
      ...[...present].filter((id) => !CORPUS_ORDER.includes(id)),
    ];
    return ordered.map((textId) => ({
      textId,
      a: mapA.get(textId) ?? null,
      b: mapB.get(textId) ?? null,
    }));
  }, [figA, figB]);

  const sharedCorporaCount = useMemo(
    () => rows.filter((r) => r.a !== null && r.b !== null).length,
    [rows]
  );

  return (
    <Page wide>
      <PageHeader
        title={t('title')}
        description={t('description')}
        action={
          <div className="no-print flex flex-wrap items-center gap-2">
            <PrintHandoutButton />
            <Link href="/figures" className="btn btn-secondary text-xs">
              {t('allFigures')}
            </Link>
          </div>
        }
      />

      {/* Selector bar */}
      <section className="no-print mb-6 rounded-2xl border border-line bg-panel/50 p-4">
        <div className="flex flex-wrap items-end gap-3">
          <label className="min-w-44 flex-1 space-y-1">
            <span className="block text-xs font-medium text-fg-faint">{t('figureALabel')}</span>
            <select
              value={slugA}
              onChange={(e) => setPair(e.target.value, slugB)}
              aria-label={t('figureALabel')}
              className="h-10 w-full rounded-xl border border-line bg-bg px-3 text-sm text-fg outline-none focus:border-accent"
            >
              {allFigures.length === 0 ? (
                <option value={slugA}>{slugA}</option>
              ) : (
                allFigures.map((f) => (
                  <option key={f.slug} value={f.slug}>
                    {f.name}
                  </option>
                ))
              )}
            </select>
          </label>

          <button
            type="button"
            onClick={() => setPair(slugB, slugA)}
            aria-label={t('swap')}
            title={t('swap')}
            className="btn btn-secondary h-10 px-3"
          >
            <ArrowLeftRight className="h-4 w-4" aria-hidden />
          </button>

          <label className="min-w-44 flex-1 space-y-1">
            <span className="block text-xs font-medium text-fg-faint">{t('figureBLabel')}</span>
            <select
              value={slugB}
              onChange={(e) => setPair(slugA, e.target.value)}
              aria-label={t('figureBLabel')}
              className="h-10 w-full rounded-xl border border-line bg-bg px-3 text-sm text-fg outline-none focus:border-accent"
            >
              {allFigures.length === 0 ? (
                <option value={slugB}>{slugB}</option>
              ) : (
                allFigures.map((f) => (
                  <option key={f.slug} value={f.slug}>
                    {f.name}
                  </option>
                ))
              )}
            </select>
          </label>
        </div>
      </section>

      {error ? <Empty icon={Users} title={t('loadError')}>{error}</Empty> : null}

      {loading ? (
        <div className="space-y-3" aria-busy="true">
          <div className="skeleton-shimmer h-24 rounded-2xl" />
          <div className="skeleton-shimmer h-64 rounded-2xl" />
        </div>
      ) : null}

      {!loading && !error && figA && figB ? (
        <div className="space-y-5">
          {/* Summary KPIs */}
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-2xl border border-line bg-panel/50 p-4">
              <div className="flex items-center justify-between gap-2">
                <Link href={`/figure/${encodeURIComponent(figA.slug)}`} className="text-base font-semibold text-accent hover:underline">
                  {figA.name}
                </Link>
                <span className="font-mono text-sm font-semibold tabular-nums text-fg">
                  {figA.totalMentions.toLocaleString()}
                </span>
              </div>
              <p className="mt-1 text-xs text-fg-faint">
                {t('corporaCount', { count: figA.corpora.length })}
              </p>
            </div>

            <div className="rounded-2xl border border-line bg-panel/50 p-4 text-center">
              <div className="text-xs font-medium uppercase tracking-wider text-fg-faint">
                {t('sharedCorporaLabel')}
              </div>
              <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-fg">
                {sharedCorporaCount}
              </div>
            </div>

            <div className="rounded-2xl border border-line bg-panel/50 p-4">
              <div className="flex items-center justify-between gap-2">
                <Link href={`/figure/${encodeURIComponent(figB.slug)}`} className="text-base font-semibold text-accent hover:underline">
                  {figB.name}
                </Link>
                <span className="font-mono text-sm font-semibold tabular-nums text-fg">
                  {figB.totalMentions.toLocaleString()}
                </span>
              </div>
              <p className="mt-1 text-xs text-fg-faint">
                {t('corporaCount', { count: figB.corpora.length })}
              </p>
            </div>
          </div>

          {/* Per-tradition comparison table */}
          <section className="overflow-x-auto rounded-2xl border border-line bg-bg">
            <table className="w-full border-collapse text-start text-sm">
              <thead>
                <tr className="border-b border-line bg-panel/60 text-xs uppercase tracking-wider text-fg-faint">
                  <th className="px-4 py-3 text-start font-medium">{t('colTradition')}</th>
                  <th className="px-4 py-3 text-start font-medium">{figA.name}</th>
                  <th className="px-4 py-3 text-start font-medium">{figB.name}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line-soft">
                {rows.map((row) => (
                  <tr key={row.textId} className="align-top">
                    <td className="px-4 py-3">
                      <span className={getTextChipClass(row.textId)}>{getTextLabel(row.textId)}</span>
                    </td>
                    <td className="px-4 py-3">
                      {row.a ? (
                        <div className="space-y-1">
                          <div className="font-mono text-sm font-semibold tabular-nums text-fg">
                            {row.a.mentions.toLocaleString()}{' '}
                            <span className="font-sans text-xs font-normal text-fg-faint">
                              {row.a.unit === 'surah' ? t('unitSurah') : t('unitVerse')}
                            </span>
                          </div>
                          <div className="flex flex-wrap gap-1" dir="auto">
                            {row.a.forms.slice(0, 4).map((form) => (
                              <span key={form} className="rounded border border-line-soft bg-panel px-1.5 py-0.5 text-xs text-fg-muted">
                                {form}
                              </span>
                            ))}
                          </div>
                        </div>
                      ) : (
                        <span className="text-xs text-fg-faint">—</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      {row.b ? (
                        <div className="space-y-1">
                          <div className="font-mono text-sm font-semibold tabular-nums text-fg">
                            {row.b.mentions.toLocaleString()}{' '}
                            <span className="font-sans text-xs font-normal text-fg-faint">
                              {row.b.unit === 'surah' ? t('unitSurah') : t('unitVerse')}
                            </span>
                          </div>
                          <div className="flex flex-wrap gap-1" dir="auto">
                            {row.b.forms.slice(0, 4).map((form) => (
                              <span key={form} className="rounded border border-line-soft bg-panel px-1.5 py-0.5 text-xs text-fg-muted">
                                {form}
                              </span>
                            ))}
                          </div>
                        </div>
                      ) : (
                        <span className="text-xs text-fg-faint">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <p className="text-xs text-fg-faint">{t('unitHonestyNote')}</p>

          {/* Classroom Quick-Weigh links */}
          <div className="no-print flex flex-wrap gap-2">
            <Link
              href={`/weigh?input=${encodeURIComponent(`How many times does ${figA.name} appear across the books?`)}`}
              className="btn btn-secondary text-xs"
            >
              <Scale className="h-3.5 w-3.5" aria-hidden />
              {t('weighFigure', { name: figA.name })}
              <ArrowRight className="h-3.5 w-3.5 rtl:rotate-180" aria-hidden />
            </Link>
            <Link
              href={`/weigh?input=${encodeURIComponent(`How many times does ${figB.name} appear across the books?`)}`}
              className="btn btn-secondary text-xs"
            >
              <Scale className="h-3.5 w-3.5" aria-hidden />
              {t('weighFigure', { name: figB.name })}
              <ArrowRight className="h-3.5 w-3.5 rtl:rotate-180" aria-hidden />
            </Link>
          </div>
        </div>
      ) : null}
    </Page>
  );
}

export function FigureCompareClient() {
  return (
    <Suspense fallback={null}>
      <FigureCompareInner />
    </Suspense>
  );
}
