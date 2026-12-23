'use client';

import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useRouter } from '@/i18n/navigation';
import { useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { Bookmark, CheckCircle2, Compass, Copy, Download, Loader2, Plus, Share2, Trash2, X } from 'lucide-react';
import { Page, PageHeader, Empty } from '@/components/Shell';
import { JourneyProgressStrip } from '@/components/JourneyProgressStrip';
import { api, ApiError, prefetchJourneyGraph, prefetchThemeJourney } from '@/lib/api';
import { useGamificationStore, useJourneysStore } from '@/store';
import { decodeJourneyShare } from '@/lib/journey-export';
import { pickBalancedStarterKeys } from '@/lib/journey-gamification';
import { CURATED_WORLD_JOURNEYS, type CuratedWorldJourney } from '@/lib/curated-journeys';
import { passageReference } from '@/lib/passage-ref';
import type { JourneyProgress, JourneySummary, Topic } from '@ilm/shared';
import { getTextLabel } from '@/lib/utils';

export default function JourneysPage() {
  return (
    <Page>
      <Suspense fallback={<JourneysSkeleton />}>
        <Journeys />
      </Suspense>
    </Page>
  );
}

function JourneysSkeleton() {
  return (
    <div className="space-y-3 py-4" aria-hidden="true">
      {[0, 1, 2].map((i) => (
        <div key={i} className="animate-pulse rounded-xl border border-line bg-panel/40 p-4">
          <div className="h-4 w-48 rounded bg-line/60" />
          <div className="mt-2 h-3 w-72 max-w-full rounded bg-line/40" />
          <div className="mt-2.5 h-2.5 w-36 rounded bg-line/40" />
        </div>
      ))}
    </div>
  );
}

function Journeys() {
  const t = useTranslations('journeys');
  const topicsT = useTranslations('topics');
  const router = useRouter();
  const params = useSearchParams();

  const journeys = useJourneysStore((s) => s.journeys);
  const loaded = useJourneysStore((s) => s.loaded);
  const loadStore = useJourneysStore((s) => s.load);
  const createJourney = useJourneysStore((s) => s.create);
  const removeJourney = useJourneysStore((s) => s.removeJourney);

  const gamifiedMode = useGamificationStore((s) => s.gamifiedMode);

  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [busy, setBusy] = useState(false);
  const [importing, setImporting] = useState(false);
  const [dismissedImport, setDismissedImport] = useState(false);
  const [duplicatingId, setDuplicatingId] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const [topics, setTopics] = useState<Topic[]>([]);
  const [launchingSlug, setLaunchingSlug] = useState<string | null>(null);
  const [serverProgress, setServerProgress] = useState<Record<string, JourneyProgress>>({});

  const importToken = params.get('import');
  const sharedImport = useMemo(
    () => (dismissedImport ? null : decodeJourneyShare(importToken)),
    [importToken, dismissedImport]
  );

  useEffect(() => {
    void loadStore(true);
    let cancelled = false;
    api
      .topics()
      .then((d) => {
        if (!cancelled) setTopics(d.topics);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [loadStore]);

  useEffect(() => {
    if (!loaded || journeys.length === 0) {
      setServerProgress({});
      return;
    }
    let cancelled = false;
    void Promise.all(
      journeys.map(async (journey) => {
        const progress = await api.journeyProgress(journey.id);
        return [journey.id, progress] as const;
      })
    )
      .then((entries) => {
        if (!cancelled) setServerProgress(Object.fromEntries(entries));
      })
      .catch(() => {
        // The list still renders; progress falls back to an empty ledger rather
        // than showing stale local counts.
        if (!cancelled) setServerProgress({});
      });
    return () => {
      cancelled = true;
    };
  }, [loaded, journeys]);

  useEffect(() => {
    if (!announcement) return;
    const timer = setTimeout(() => setAnnouncement(''), 5000);
    return () => clearTimeout(timer);
  }, [announcement]);

  const uniqueName = useCallback(
    (base: string) => {
      const existingNames = new Set(journeys.map((j) => j.name.toLowerCase()));
      if (!existingNames.has(base.toLowerCase())) return base.slice(0, 80);
      for (let i = 2; i < 20; i += 1) {
        const candidate = `${base.slice(0, 74)} (${i})`;
        if (!existingNames.has(candidate.toLowerCase())) return candidate;
      }
      return `${base.slice(0, 70)} ${Date.now() % 10000}`;
    },
    [journeys]
  );

  const create = useCallback(
    async (event: React.FormEvent) => {
      event.preventDefault();
      const trimmed = name.trim();
      if (!trimmed || busy) return;
      setBusy(true);
      setError(null);
      try {
        const journey = await createJourney(trimmed, description.trim() || undefined);
        setName('');
        setDescription('');
        setAnnouncement(t('created', { name: journey.name }));
        router.push(`/journeys/${journey.id}`);
      } catch (caught) {
        setError(caught instanceof ApiError ? caught.message : t('createFailed'));
      } finally {
        setBusy(false);
      }
    },
    [name, description, busy, createJourney, router, t]
  );

  const handleImportShared = useCallback(async () => {
    if (!sharedImport || importing) return;
    setImporting(true);
    setError(null);
    try {
      const finalName = uniqueName(sharedImport.name);
      const journey = await createJourney(
        finalName,
        sharedImport.description,
        sharedImport.keys,
        sharedImport.notes
      );
      setAnnouncement(t('imported', { name: journey.name, count: journey.nodeCount }));
      router.push(`/journeys/${journey.id}`);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : t('importFailed'));
    } finally {
      setImporting(false);
    }
  }, [sharedImport, importing, uniqueName, createJourney, router, t]);

  const duplicate = useCallback(
    async (journey: JourneySummary) => {
      setDuplicatingId(journey.id);
      setError(null);
      try {
        const { graph } = await api.journeyGraph(journey.id);
        const ordered = [...graph.nodes].sort((a, b) => a.position - b.position);
        const notes: Record<string, string | null> = {};
        for (const n of ordered) if (n.note) notes[n.passageKey] = n.note;
        const copyName = uniqueName(`${journey.name.slice(0, 72)} (${t('copySuffix')})`);
        const created = await createJourney(
          copyName,
          journey.description ?? undefined,
          ordered.map((n) => n.passageKey),
          notes
        );
        setAnnouncement(t('duplicated', { name: created.name }));
      } catch (caught) {
        setError(caught instanceof ApiError ? caught.message : t('createFailed'));
      } finally {
        setDuplicatingId(null);
      }
    },
    [uniqueName, createJourney, t]
  );

  const remove = useCallback(
    async (journey: JourneySummary) => {
      setError(null);
      try {
        await removeJourney(journey.id);
        setAnnouncement(t('deleted', { name: journey.name }));
      } catch (caught) {
        setError(caught instanceof ApiError ? caught.message : t('deleteFailed'));
      }
    },
    [removeJourney, t]
  );

  const launchStarter = useCallback(
    async (topic: Topic) => {
      if (launchingSlug) return;
      setLaunchingSlug(topic.slug);
      setError(null);
      try {
        const res = await api.journey(topic.theme, 24);
        const keys = pickBalancedStarterKeys(res.journey, 6);
        if (keys.length === 0) {
          setError(t('starterEmpty'));
          return;
        }
        const label = topicsT(`items.${topic.slug}.label`);
        const blurb = topicsT(`items.${topic.slug}.blurb`);
        const finalName = uniqueName(label);
        const created = await createJourney(finalName, blurb, keys);
        setAnnouncement(t('created', { name: created.name }));
        router.push(`/journeys/${created.id}?mode=walk`);
      } catch (caught) {
        setError(caught instanceof ApiError ? caught.message : t('createFailed'));
      } finally {
        setLaunchingSlug(null);
      }
    },
    [launchingSlug, topicsT, uniqueName, createJourney, router, t]
  );

  const launchCuratedWorldJourney = useCallback(
    async (starter: CuratedWorldJourney) => {
      if (launchingSlug) return;
      setLaunchingSlug(starter.slug);
      setError(null);
      try {
        const created = await createJourney(uniqueName(starter.title), starter.blurb, starter.passageKeys);
        router.push(`/journeys/${encodeURIComponent(created.id)}?mode=walk`);
      } catch (caught) {
        setError(caught instanceof ApiError ? caught.message : 'Could not start that journey.');
      } finally {
        setLaunchingSlug(null);
      }
    },
    [launchingSlug, uniqueName, createJourney, router]
  );

  const empty = params.get('empty') === '1';

  return (
    <>
      <PageHeader title={t('title')} description={t('description')} />

      <JourneyProgressStrip />

      <section aria-labelledby="world-journeys-heading" className="mb-8">
        <div className="mb-3">
          <h2 id="world-journeys-heading" className="inline-flex items-center gap-1.5 text-sm font-semibold text-fg">
            <Compass className="h-4 w-4 text-accent" aria-hidden />
            World-Tradition Starter Journeys
          </h2>
          <p className="mt-0.5 text-xs text-fg-muted">
            Zero-prose reading paths spanning Abrahamic &amp; Dharmic/Eastern primary texts. Launch your own editable copy in one tap.
          </p>
        </div>
        <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
          {CURATED_WORLD_JOURNEYS.map((starter) => {
            const isLaunching = launchingSlug === starter.slug;
            return (
              <button
                key={starter.slug}
                type="button"
                disabled={launchingSlug !== null}
                onClick={() => void launchCuratedWorldJourney(starter)}
                className="float-tile group flex flex-col items-start rounded-xl border border-line p-3.5 text-start active:scale-[0.99] hover:border-accent/60 disabled:opacity-60"
              >
                <div className="flex w-full items-center justify-between gap-2">
                  <span className="text-sm font-medium text-fg group-hover:text-accent">
                    {starter.title}
                  </span>
                  {isLaunching ? (
                    <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-accent" aria-hidden />
                  ) : (
                    <Plus className="h-3.5 w-3.5 shrink-0 text-fg-faint group-hover:text-accent" aria-hidden />
                  )}
                </div>
                <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-fg-muted">
                  {starter.blurb}
                </p>
                <span className="mt-2 text-[11px] text-fg-faint">
                  {starter.corpora.map((c) => getTextLabel(c, true)).join(' · ')}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {topics.length > 0 ? (
        <section aria-labelledby="starter-journeys-heading" className="mb-8">
          <div className="mb-3">
            <h2 id="starter-journeys-heading" className="inline-flex items-center gap-1.5 text-sm font-semibold text-fg">
              <Compass className="h-4 w-4 text-accent" aria-hidden />
              {t('starterHeading')}
            </h2>
            <p className="mt-0.5 text-xs text-fg-muted">{t('starterBody')}</p>
          </div>
          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {topics.slice(0, 6).map((topic) => {
              const isLaunching = launchingSlug === topic.slug;
              return (
                <button
                  key={topic.slug}
                  type="button"
                  disabled={launchingSlug !== null}
                  onMouseEnter={() => prefetchThemeJourney(topic.theme, 24)}
                  onFocus={() => prefetchThemeJourney(topic.theme, 24)}
                  onClick={() => void launchStarter(topic)}
                  className="float-tile group flex flex-col items-start rounded-xl border border-line p-3.5 text-start hover:border-accent/60 disabled:opacity-60"
                >
                  <div className="flex w-full items-center justify-between gap-2">
                    <span className="text-sm font-medium text-fg group-hover:text-accent">
                      {topicsT(`items.${topic.slug}.label`)}
                    </span>
                    {isLaunching ? (
                      <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-accent" aria-hidden />
                    ) : (
                      <Plus className="h-3.5 w-3.5 shrink-0 text-fg-faint group-hover:text-accent" aria-hidden />
                    )}
                  </div>
                  <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-fg-muted">
                    {topicsT(`items.${topic.slug}.blurb`)}
                  </p>
                  <span className="mt-2 text-[11px] text-fg-faint">
                    {topicsT('texts', { count: topic.corpora.length })} · {topicsT('passages', { count: topic.passages })}
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      ) : null}

      {sharedImport ? (
        <section
          aria-label={t('importHeading')}
          className="mb-6 rounded-2xl border border-accent/40 bg-accent-soft/30 p-4 sm:p-5"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="inline-flex items-center gap-1.5 text-xs font-medium text-accent">
                <Share2 className="h-3.5 w-3.5" aria-hidden />
                {t('importHeading')}
              </p>
              <h2 className="mt-1 text-base font-semibold">{sharedImport.name}</h2>
              {sharedImport.description ? (
                <p className="mt-0.5 text-sm text-fg-muted">{sharedImport.description}</p>
              ) : null}
              <p className="mt-2 text-xs text-fg-muted">
                {t('summary', { count: sharedImport.keys.length })} ·{' '}
                {sharedImport.keys
                  .slice(0, 5)
                  .map((k) => passageReference(k))
                  .join(', ')}
                {sharedImport.keys.length > 5 ? ` +${sharedImport.keys.length - 5}` : ''}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setDismissedImport(true)}
              aria-label={t('close')}
              className="icon-btn shrink-0"
            >
              <X className="h-4 w-4" aria-hidden />
            </button>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              disabled={importing}
              onClick={() => void handleImportShared()}
              className="btn btn-primary px-3.5 py-2 text-xs"
            >
              {importing ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
              ) : (
                <Download className="h-4 w-4" aria-hidden />
              )}
              {t('importAction')}
            </button>
            <button
              type="button"
              onClick={() => setDismissedImport(true)}
              className="btn btn-secondary px-3 py-2 text-xs"
            >
              {t('cancel')}
            </button>
          </div>
        </section>
      ) : null}

      <p
        role="status"
        aria-live="polite"
        className={announcement ? 'mb-4 rounded-lg border border-line bg-panel p-3 text-sm text-fg-muted' : 'sr-only'}
      >
        {announcement}
      </p>

      <form onSubmit={create} className="mb-8 rounded-2xl border border-line bg-panel/40 p-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="journey-name" className="mb-1 block text-xs font-medium text-fg-muted">
              {t('newLabel')}
            </label>
            <input
              id="journey-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t('newPlaceholder')}
              maxLength={80}
              className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-fg"
            />
          </div>
          <div>
            <label htmlFor="journey-desc" className="mb-1 block text-xs font-medium text-fg-muted">
              {t('descriptionLabel')}
            </label>
            <input
              id="journey-desc"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={t('descriptionPlaceholder')}
              maxLength={280}
              className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-fg"
            />
          </div>
        </div>
        <div className="mt-3 flex justify-end">
          <button type="submit" disabled={!name.trim() || busy} className="btn btn-primary">
            {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Plus className="h-4 w-4" aria-hidden />}
            {t('create')}
          </button>
        </div>
      </form>

      {error ? (
        <p className="mb-4 rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200">
          {error}
        </p>
      ) : null}

      {!loaded ? (
        <JourneysSkeleton />
      ) : journeys.length === 0 ? (
        <Empty icon={Bookmark} title={t('emptyTitle')}>
          {t('emptyBody')}
        </Empty>
      ) : (
        <ul className="space-y-2">
          {journeys.map((j) => {
            const prog = serverProgress[j.id];
            const completedCount = prog?.completedPassages.length ?? 0;
            const totalCount = j.nodeCount;
            const pct = totalCount > 0 ? Math.min(100, Math.round((completedCount / totalCount) * 100)) : 0;
            const isComplete = totalCount > 0 && completedCount >= totalCount;
            return (
              <li
                key={j.id}
                className="flex flex-wrap items-center gap-2 rounded-xl border border-line p-4 transition-colors hover:border-accent/40"
              >
                <Link
                  href={`/journeys/${j.id}`}
                  onMouseEnter={() => prefetchJourneyGraph(j.id)}
                  onFocus={() => prefetchJourneyGraph(j.id)}
                  className="min-w-0 flex-1 group"
                >
                  <span className="flex items-center gap-1.5 font-medium group-hover:text-accent">
                    {j.name}
                    {gamifiedMode && isComplete ? (
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden />
                    ) : null}
                  </span>
                  {j.description ? <span className="mt-0.5 block text-sm text-fg-muted">{j.description}</span> : null}
                  <span className="mt-1 block text-xs text-fg-faint">
                    {t('summary', { count: j.nodeCount })}
                    {j.corpora.length ? ` · ${j.corpora.map((c) => getTextLabel(c)).join(', ')}` : ''}
                  </span>
                  {gamifiedMode && totalCount > 0 ? (
                    <span className="mt-2 flex items-center gap-2">
                      <span className="h-1.5 w-28 overflow-hidden rounded-full bg-line/60">
                        <span
                          className="block h-full rounded-full bg-accent transition-[width] duration-300"
                          style={{ width: `${pct}%` }}
                        />
                      </span>
                      <span className="font-mono text-[11px] tabular-nums text-fg-faint">
                        {t('walkProgressShort', { done: Math.min(completedCount, totalCount), total: totalCount })}
                      </span>
                    </span>
                  ) : null}
                </Link>
                <button
                  type="button"
                  disabled={duplicatingId !== null}
                  onClick={() => void duplicate(j)}
                  aria-label={t('duplicateNamed', { name: j.name })}
                  title={t('duplicate')}
                  className="icon-btn"
                >
                  {duplicatingId === j.id ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                  ) : (
                    <Copy className="h-4 w-4" aria-hidden />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => void remove(j)}
                  aria-label={t('deleteNamed', { name: j.name })}
                  title={t('deleteNamed', { name: j.name })}
                  className="icon-btn"
                >
                  <Trash2 className="h-4 w-4" aria-hidden />
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {empty ? <p className="sr-only">{t('emptyHint')}</p> : null}
    </>
  );
}
