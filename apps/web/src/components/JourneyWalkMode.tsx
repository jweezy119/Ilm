'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import {
  ArrowLeft,
  ArrowRight,
  ArrowLeftRight,
  Award,
  Check,
  CheckCircle2,
  CalendarDays,
  Compass,
  Loader2,
  Map as MapIcon,
  PenLine,
  Play,
  Plus,
  Share2,
  Sparkles,
} from 'lucide-react';
import type { DiscoveryCheck, JourneyGraph, TextId } from '@ilm/shared';
import { Link } from '@/i18n/navigation';
import { SourceBadge, type DisplaySource } from '@/components/SourceBadge';
import { describeEdge } from '@/lib/journey-layout';
import {
  getExplorerTier,
  type BadgeId,
} from '@/lib/journey-gamification';
import { useJourneyProgress } from '@/lib/use-journey-progress';
import { passageReference } from '@/lib/passage-ref';
import { cn, getTextLabel } from '@/lib/utils';
import { LookupableText } from '@/components/LexiconPanel';
import { PassageContextDrawer } from '@/components/PassageContextDrawer';
import { useGamificationStore } from '@/store';

const CORPUS_DOT: Record<string, string> = {
  quran: 'bg-emerald-600',
  torah: 'bg-sky-600',
  talmud: 'bg-amber-600',
  ot: 'bg-rose-600',
  nt: 'bg-violet-600',
  bukhari: 'bg-teal-600',
  muslim: 'bg-cyan-600',
  enoch: 'bg-stone-600',
  gita: 'bg-orange-600',
  dhammapada: 'bg-yellow-600',
  tao: 'bg-teal-600',
};

const CORPUS_BADGE: Record<string, string> = {
  quran: 'badge-quran',
  torah: 'badge-torah',
  talmud: 'badge-talmud',
  ot: 'badge-ot',
  nt: 'badge-nt',
  enoch: 'badge-enoch',
  gita: 'bg-orange-100 text-orange-900 dark:bg-orange-950/60 dark:text-orange-200',
  dhammapada: 'bg-yellow-100 text-yellow-900 dark:bg-yellow-950/60 dark:text-yellow-200',
  tao: 'bg-teal-100 text-teal-900 dark:bg-teal-950/60 dark:text-teal-200',
};

interface WalkToast {
  xp: number;
  badges: BadgeId[];
  completed?: boolean;
  error?: string;
  retry?: () => void;
}

/**
 * Step-by-step guided expedition through a journey's passages.
 *
 * Shows only primary texts, verifiable database relations with provenance,
 * deterministic fact-based discovery checks (when gamified mode is on), and
 * the reader's own takeaway note. Never generates commentary.
 */
export function JourneyWalkMode({
  graph,
  activePlayingKey,
  onPlayFromNode,
  onSaveNote,
  onAddSuggested,
  onOpenGraph,
  onCompareJourney,
  onOpenShare,
}: {
  graph: JourneyGraph;
  activePlayingKey?: string | null;
  onPlayFromNode: (passageKey: string) => void;
  onSaveNote: (passageKey: string, note: string | null) => Promise<void>;
  onAddSuggested: (passageKey: string) => Promise<void>;
  onOpenGraph: () => void;
  onCompareJourney: () => void;
  onOpenShare: () => void;
}) {
  const t = useTranslations('journeys');
  const ordered = useMemo(
    () => [...graph.nodes].sort((a, b) => a.position - b.position),
    [graph.nodes]
  );

  const gamifiedMode = useGamificationStore((s) => s.gamifiedMode);
  const storeXp = useGamificationStore((s) => s.xp);
  const { progress, recordStop, getCheck, answerCheck, refresh } = useJourneyProgress(graph.journey.id);
  const xp = progress?.xp ?? storeXp;
  const daysVisited = progress?.daysVisitedThisWeek ?? 0;

  const completedSet = useMemo(() => new Set(progress?.completedPassages ?? []), [progress]);
  const checkedSet = useMemo(() => new Set(progress?.checkedPassages ?? []), [progress]);

  // Start on the first uncompleted stop, or stop 0 if all done / fresh.
  const [stepIndex, setStepIndex] = useState<number>(() => {
    const firstUnread = ordered.findIndex((n) => !completedSet.has(n.passageKey));
    return firstUnread >= 0 ? firstUnread : 0;
  });
  const [showSummary, setShowSummary] = useState(false);
  const [selectedChoice, setSelectedChoice] = useState<string | null>(null);
  const [draftNote, setDraftNote] = useState('');
  const [savingNote, setSavingNote] = useState(false);
  const [savedNoteFlash, setSavedNoteFlash] = useState(false);
  const [addingKey, setAddingKey] = useState<string | null>(null);
  const [toast, setToast] = useState<WalkToast | null>(null);
  const [checkData, setCheckData] = useState<DiscoveryCheck | null>(null);
  const [checkResult, setCheckResult] = useState<{ correct: boolean; reveal: Record<string, unknown> } | null>(null);
  const [checkLoading, setCheckLoading] = useState(false);
  const [checkError, setCheckError] = useState<string | null>(null);
  const [sessionXp, setSessionXp] = useState(0);
  const [sessionBadges, setSessionBadges] = useState<BadgeId[]>([]);
  const pendingStopRef = useRef<string | null>(null);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);

  const safeIndex = Math.max(0, Math.min(stepIndex, Math.max(0, ordered.length - 1)));
  const activeNode = ordered[safeIndex];

  // Sync draft note & reset choice when switching stops. Depend on the two
  // values the effect reads rather than the node object, whose identity can
  // change on every render.
  const activePassageKey = activeNode?.passageKey;
  const activeNote = activeNode?.note;
  useEffect(() => {
    if (!activePassageKey) return;
    setDraftNote(activeNote ?? '');
    setSelectedChoice(null);
    setSavedNoteFlash(false);
  }, [activePassageKey, activeNote]);

  const showRewardToast = useCallback((xpGained: number, newBadges: BadgeId[], completed = false) => {
    if (xpGained <= 0 && newBadges.length === 0 && !completed) return;
    setSessionXp((prev) => prev + xpGained);
    if (newBadges.length > 0) {
      setSessionBadges((prev) => [...new Set([...prev, ...newBadges])]);
    }
    setToast({ xp: xpGained, badges: newBadges, completed });
  }, []);

  const retryStop = useCallback(async () => {
    // Read the ref, not the captured state: the toast can hold a retry
    // callback from the render before pendingStop was set. A stale closure
    // would see null and silently do nothing.
    const key = pendingStopRef.current;
    if (!key) return;
    pendingStopRef.current = null;
    try {
      const result = await recordStop(key);
      if (result && result.xpGained > 0) {
        showRewardToast(result.xpGained, [], result.journeyCompleted);
      } else {
        setToast({ xp: 0, badges: [], error: 'That stop is already saved.' });
      }
    } catch {
      pendingStopRef.current = key;
      setToast({ xp: 0, badges: [], error: 'Not saved yet. Tap retry.' });
    }
  }, [recordStop, showRewardToast]);

  const markStop = useCallback(
    async (passageKey: string) => {
      if (!gamifiedMode) return;
      pendingStopRef.current = null;
      try {
        const result = await recordStop(passageKey);
        if (result && result.xpGained > 0) {
          showRewardToast(result.xpGained, [], result.journeyCompleted);
        }
      } catch {
        // A failed ledger write must not trap the reader on a stop. Keep the
        // act pending and let them retry without losing their place.
        pendingStopRef.current = passageKey;
        setToast({ xp: 0, badges: [], error: 'Not saved yet. Tap retry.', retry: retryStop });
      }
    },
    [gamifiedMode, recordStop, showRewardToast, retryStop]
  );

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 3200);
    return () => clearTimeout(timer);
  }, [toast]);


  const goPrev = useCallback(() => {
    if (showSummary) {
      setShowSummary(false);
      return;
    }
    setStepIndex((i) => Math.max(0, i - 1));
  }, [showSummary]);

  const goNext = useCallback(async () => {
    if (showSummary) {
      setShowSummary(false);
      return;
    }
    if (activeNode && gamifiedMode) void markStop(activeNode.passageKey);
    if (safeIndex < ordered.length - 1) {
      setStepIndex(safeIndex + 1);
    } else {
      setShowSummary(true);
    }
  }, [activeNode, gamifiedMode, markStop, safeIndex, showSummary, ordered.length]);

  // Keyboard navigation (ArrowLeft / ArrowRight) when not typing inside a textarea/input.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === 'TEXTAREA' || target.tagName === 'INPUT' || target.isContentEditable)) {
        return;
      }
      if (event.key === 'ArrowRight') {
        event.preventDefault();
        goNext();
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault();
        goPrev();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [goNext, goPrev]);

  const activeEdges = useMemo(() => {
    if (!activeNode) return [];
    return graph.edges
      .filter((e) => e.from === activeNode.passageKey || e.to === activeNode.passageKey)
      .sort((a, b) => b.strength - a.strength);
  }, [graph.edges, activeNode]);

  const activeSuggestions = useMemo(() => {
    if (!activeNode) return [];
    return graph.suggested.filter((s) => s.from === activeNode.passageKey).slice(0, 3);
  }, [graph.suggested, activeNode]);

  useEffect(() => {
    if (!activeNode || !gamifiedMode || showSummary) {
      setCheckData(null);
      setCheckResult(null);
      setCheckError(null);
      return;
    }
    if (progress?.checkedPassages.includes(activeNode.passageKey) && selectedChoice === null) {
      setCheckData(null);
      setCheckResult(null);
      return;
    }

    let cancelled = false;
    setCheckLoading(true);
    setCheckError(null);
    void getCheck(activeNode.passageKey)
      .then((check) => {
        if (!cancelled) setCheckData(check);
      })
      .catch(() => {
        if (!cancelled) setCheckError('That check could not be loaded.');
      })
      .finally(() => {
        if (!cancelled) setCheckLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeNode, gamifiedMode, showSummary, progress?.checkedPassages, selectedChoice, getCheck]);

  const handleSelectOption = async (optionId: string, answer: string) => {
    if (!activeNode || selectedChoice !== null || checkLoading) return;
    setSelectedChoice(optionId);
    setCheckLoading(true);
    try {
      const result = await answerCheck(activeNode.passageKey, answer);
      if (result) {
        setCheckResult({ correct: result.correct, reveal: result.reveal as Record<string, unknown> });
        if (result.xpGained > 0) showRewardToast(result.xpGained, [], false);
      }
    } catch {
      setCheckError('That answer could not be verified.');
    } finally {
      setCheckLoading(false);
    }
  };

  const handleSaveTakeaway = async () => {
    if (!activeNode || savingNote) return;
    setSavingNote(true);
    try {
      const trimmed = draftNote.trim() || null;
      await onSaveNote(activeNode.passageKey, trimmed);
      await refresh();
      setSavedNoteFlash(true);
      setTimeout(() => setSavedNoteFlash(false), 2200);
    } finally {
      setSavingNote(false);
    }
  };

  const handleAddSuggestion = async (key: string) => {
    if (addingKey) return;
    setAddingKey(key);
    try {
      await onAddSuggested(key);
    } finally {
      setAddingKey(null);
    }
  };

  const corporaInJourney = useMemo(
    () => [...new Set(ordered.filter((n) => !n.missing).map((n) => n.textId))],
    [ordered]
  );
  const notesCount = useMemo(() => ordered.filter((n) => Boolean(n.note?.trim())).length, [ordered]);
  const tierInfo = getExplorerTier(xp);

  if (!activeNode) return null;

  const progressPct = ordered.length > 0 ? Math.round(((safeIndex + 1) / ordered.length) * 100) : 0;

  if (showSummary) {
    return (
      <section className="animate-step-in mx-auto max-w-2xl rounded-2xl border border-line bg-panel/40 p-6 sm:p-8">
        <div className="flex items-center gap-3">
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-accent-soft text-accent">
            <Award className="h-5 w-5" aria-hidden />
          </span>
          <div>
            <p className="text-xs font-medium uppercase tracking-wider text-accent">
              {t('walkCompleteKicker')}
            </p>
            <h2 className="text-xl font-semibold tracking-tight">{graph.journey.name}</h2>
          </div>
        </div>

        <p className="mt-3 text-sm leading-relaxed text-fg-muted">{t('walkCompleteBody')}</p>

        <dl className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-xl border border-line bg-raised p-3.5">
            <dt className="text-xs text-fg-muted">{t('summaryStops')}</dt>
            <dd className="mt-1 text-xl font-semibold tabular-nums">{ordered.length}</dd>
          </div>
          <div className="rounded-xl border border-line bg-raised p-3.5">
            <dt className="text-xs text-fg-muted">{t('summaryTraditions')}</dt>
            <dd className="mt-1 text-xl font-semibold tabular-nums">{corporaInJourney.length}</dd>
          </div>
          <div className="rounded-xl border border-line bg-raised p-3.5">
            <dt className="text-xs text-fg-muted">{t('summaryConnections')}</dt>
            <dd className="mt-1 text-xl font-semibold tabular-nums">{graph.edges.length}</dd>
          </div>
          <div className="rounded-xl border border-line bg-raised p-3.5">
            <dt className="text-xs text-fg-muted">{t('summaryNotes')}</dt>
            <dd className="mt-1 text-xl font-semibold tabular-nums">{notesCount}</dd>
          </div>
        </dl>

        {gamifiedMode && (sessionXp > 0 || sessionBadges.length > 0) ? (
          <div className="mt-5 rounded-xl border border-accent/30 bg-accent-soft/30 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <span className="inline-flex items-center gap-1.5 font-medium text-accent">
                <Sparkles className="h-4 w-4" aria-hidden />
                {t('walkXpEarned', { xp: sessionXp })}
              </span>
              <span className="text-xs text-fg-muted">
                {t(`tier_${tierInfo.tier.id}`)} · {xp} XP
              </span>
            </div>
            {sessionBadges.length > 0 ? (
              <div className="mt-3 flex flex-wrap gap-1.5">
                {sessionBadges.map((badgeId) => (
                  <span
                    key={badgeId}
                    className="inline-flex items-center gap-1 rounded-full bg-raised px-2.5 py-1 text-xs font-medium text-fg shadow-sm"
                  >
                    <Award className="h-3.5 w-3.5 text-accent" aria-hidden />
                    {t(`badge_${badgeId}`)}
                  </span>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}

        <div className="mt-6 flex flex-wrap gap-2">
          <button type="button" onClick={onOpenGraph} className="btn btn-primary text-xs">
            <MapIcon className="h-4 w-4" aria-hidden />
            {t('viewGraphMap')}
          </button>
          {ordered.filter((n) => !n.missing).length >= 2 ? (
            <button type="button" onClick={onCompareJourney} className="btn btn-secondary text-xs">
              <ArrowLeftRight className="h-4 w-4" aria-hidden />
              {t('compareJourney')}
            </button>
          ) : null}
          <button type="button" onClick={onOpenShare} className="btn btn-secondary text-xs">
            <Share2 className="h-4 w-4" aria-hidden />
            {t('shareAndExport')}
          </button>
          <button
            type="button"
            onClick={() => {
              setStepIndex(0);
              setShowSummary(false);
            }}
            className="btn btn-ghost text-xs"
          >
            {t('walkAgain')}
          </button>
        </div>
      </section>
    );
  }

  const isPlaying = activePlayingKey === activeNode.passageKey;
  const alreadyChecked = checkedSet.has(activeNode.passageKey);

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      {/* Progress & Stepper Header */}
      <div className="rounded-2xl border border-line bg-panel/40 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-medium text-fg">
            {t('walkStepCounter', { current: safeIndex + 1, total: ordered.length })}
          </span>

          {gamifiedMode ? (
            <div className="flex items-center gap-3 text-fg-muted">
              {daysVisited > 0 ? (
                <span className="inline-flex items-center gap-1 font-medium text-emerald-700 dark:text-emerald-300">
                  <CalendarDays className="h-3.5 w-3.5" aria-hidden />
                  {t('daysVisited', { count: daysVisited })}
                </span>
              ) : null}
              <span className="inline-flex items-center gap-1 font-mono tabular-nums text-accent">
                <Sparkles className="h-3.5 w-3.5" aria-hidden />
                {xp} XP
              </span>
            </div>
          ) : null}
        </div>

        {/* Continuous progress bar */}
        <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-line/60">
          <div
            className="h-full rounded-full bg-accent transition-[width] duration-300 ease-out"
            style={{ width: `${progressPct}%` }}
          />
        </div>

        {/* Interactive stop pills */}
        <div className="mt-3 flex flex-wrap items-center gap-1.5" role="tablist" aria-label={t('walkStepsLabel')}>
          {ordered.map((node, idx) => {
            const isCurrent = idx === safeIndex;
            const isVisited = completedSet.has(node.passageKey);
            return (
              <button
                key={node.passageKey}
                type="button"
                role="tab"
                aria-selected={isCurrent}
                onClick={() => setStepIndex(idx)}
                title={`${idx + 1}. ${passageReference(node.passageKey)} (${getTextLabel(node.textId, true)})`}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition-all duration-150',
                  isCurrent
                    ? 'border-accent bg-accent-soft font-medium text-accent shadow-sm'
                    : isVisited
                      ? 'border-line bg-raised text-fg-muted hover:border-accent/50'
                      : 'border-transparent bg-panel text-fg-faint hover:text-fg'
                )}
              >
                <span
                  className={cn('h-2 w-2 rounded-full', CORPUS_DOT[node.textId] ?? 'bg-fg-faint')}
                  aria-hidden
                />
                <span className="font-mono tabular-nums">{idx + 1}</span>
                {gamifiedMode && isVisited ? (
                  <Check className="h-3 w-3 text-emerald-600 dark:text-emerald-400" aria-hidden />
                ) : null}
              </button>
            );
          })}
        </div>
      </div>

      {/* Subtle XP / Badge feedback toast */}
      {gamifiedMode && toast ? (
        <div
          role="status"
          aria-live="polite"
          className="animate-pop flex flex-wrap items-center justify-between gap-2 rounded-xl border border-accent/30 bg-accent-soft/40 px-4 py-2.5 text-xs font-medium text-accent"
        >
          <span className="inline-flex items-center gap-1.5">
            <Sparkles className="h-3.5 w-3.5" aria-hidden />
            {toast.xp > 0 ? `+${toast.xp} XP` : null}
            {toast.completed ? ` · ${t('walkCompleteKicker')}` : null}
          </span>
          {toast.badges.length > 0 ? (
            <span className="inline-flex items-center gap-1 text-fg">
              <Award className="h-3.5 w-3.5 text-accent" aria-hidden />
              {toast.badges.map((b) => t(`badge_${b}`)).join(', ')}
            </span>
          ) : null}

          {toast.error ? (
            <span className="inline-flex items-center gap-2 text-fg">
              {toast.error}
              {toast.retry ? (
                <button type="button" onClick={() => void toast.retry?.()} className="underline">
                  Retry
                </button>
              ) : null}
            </span>
          ) : null}
        </div>
      ) : null}

      {/* Primary Text Card — supports left/right touch swipe on mobile */}
      <article
        key={activeNode.passageKey}
        onTouchStart={(e) => {
          const touch = e.touches[0];
          if (!touch) return;
          touchStartRef.current = { x: touch.clientX, y: touch.clientY };
        }}
        onTouchEnd={(e) => {
          const start = touchStartRef.current;
          touchStartRef.current = null;
          const touch = e.changedTouches[0];
          if (!start || !touch) return;
          const dx = touch.clientX - start.x;
          const dy = touch.clientY - start.y;
          if (Math.abs(dx) >= 56 && Math.abs(dx) > Math.abs(dy) * 1.4) {
            if (dx < 0) goNext();
            else goPrev();
          }
        }}
        className="animate-step-in rounded-2xl border border-line bg-raised p-5 shadow-sm sm:p-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className={cn(CORPUS_BADGE[activeNode.textId] ?? 'badge bg-panel text-fg-muted')}>
              {getTextLabel(activeNode.textId)}
            </span>
            <h2 className="text-base font-semibold tracking-tight">
              {passageReference(activeNode.passageKey)}
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {activeNode.preview ? (
              <button
                type="button"
                onClick={() => onPlayFromNode(activeNode.passageKey)}
                className={cn(
                  'btn px-2.5 py-1.5 text-xs',
                  isPlaying ? 'btn-primary' : 'btn-secondary'
                )}
              >
                <Play className="h-3.5 w-3.5 fill-current" aria-hidden />
                {t('playFromHere')}
              </button>
            ) : null}
            {!activeNode.missing ? (
              <Link
                href={`/passage/${activeNode.passageKey.split(':').map(encodeURIComponent).join('/')}`}
                className="btn btn-secondary px-2.5 py-1.5 text-xs"
              >
                {t('openPassage')}
              </Link>
            ) : null}
          </div>
        </div>

        {activeNode.originalText ? (
          <LookupableText
            text={activeNode.originalText}
            dir={activeNode.textId === 'quran' || activeNode.textId === 'torah' || activeNode.textId === 'talmud' || activeNode.textId === 'ot' ? 'rtl' : 'ltr'}
            className="mt-4 text-xl leading-loose text-fg"
          />
        ) : null}

        {activeNode.preview ? (
          <LookupableText
            text={activeNode.preview}
            subtle
            className="mt-3 text-[15px] leading-relaxed text-fg-muted"
          />
        ) : null}

        {!activeNode.missing ? (
          <div className="mt-3">
            <PassageContextDrawer passageKey={activeNode.passageKey} windowSize={2} compact />
          </div>
        ) : null}

        {activeNode.missing ? (
          <p className="mt-3 text-xs text-red-700 dark:text-red-300">{t('missingBody')}</p>
        ) : null}

        {/* Detected connections for this stop */}
        {activeEdges.length > 0 ? (
          <div className="mt-5 border-t border-line-soft pt-4">
            <h3 className="text-xs font-medium uppercase tracking-wider text-fg-faint">
              {t('walkConnectionsHeading', { count: activeEdges.length })}
            </h3>
            <ul className="mt-2 space-y-2">
              {activeEdges.slice(0, 4).map((edge) => {
                const otherKey = edge.from === activeNode.passageKey ? edge.to : edge.from;
                const otherIdx = ordered.findIndex((n) => n.passageKey === otherKey);
                return (
                  <li
                    key={`${edge.from}->${edge.to}:${edge.kind}`}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-panel/50 px-3 py-2 text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <button
                        type="button"
                        onClick={() => {
                          if (otherIdx >= 0) setStepIndex(otherIdx);
                        }}
                        className="font-medium text-fg hover:text-accent hover:underline"
                      >
                        {passageReference(otherKey)}
                      </button>
                      <span className="ms-2 text-fg-muted">{describeEdge(edge, t)}</span>
                    </div>
                    <SourceBadge source={edge.provenance as DisplaySource} />
                  </li>
                );
              })}
            </ul>
          </div>
        ) : null}

        {/* Suggested next passages from the database */}
        {activeSuggestions.length > 0 ? (
          <div className="mt-4 border-t border-line-soft pt-4">
            <h3 className="text-xs font-medium uppercase tracking-wider text-fg-faint">
              {t('suggestedHeading')}
            </h3>
            <ul className="mt-2 space-y-1.5">
              {activeSuggestions.map((s) => (
                <li
                  key={`${s.from}->${s.to}:${s.kind}`}
                  className="flex items-center justify-between gap-2 rounded-xl border border-dashed border-line bg-panel/30 px-3 py-2 text-xs"
                >
                  <div className="min-w-0 flex-1">
                    <span className="font-medium text-fg">{passageReference(s.to)}</span>
                    {s.targetTextId ? (
                      <span className="ms-1.5 text-fg-muted">{getTextLabel(s.targetTextId, true)}</span>
                    ) : null}
                    <span className="ms-2 text-fg-faint">{describeEdge(s, t)}</span>
                  </div>
                  <button
                    type="button"
                    disabled={addingKey !== null}
                    onClick={() => void handleAddSuggestion(s.to)}
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-line bg-raised px-2 py-1 text-[11px] font-medium text-fg transition-colors hover:border-accent hover:text-accent disabled:opacity-60"
                  >
                    {addingKey === s.to ? (
                      <Loader2 className="h-3 w-3 animate-spin" aria-hidden />
                    ) : (
                      <Plus className="h-3 w-3" aria-hidden />
                    )}
                    {t('add')}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </article>

      {/* Fact-Based Discovery Check (Gamified Mode only) */}
      {gamifiedMode && (checkData || checkResult || alreadyChecked || checkLoading || checkError) ? (
        <section className="animate-step-in rounded-2xl border border-line bg-panel/40 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-accent">
              <Compass className="h-3.5 w-3.5" aria-hidden />
              {t('discoveryCheckTitle')}
            </h3>
            {alreadyChecked ? (
              <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-600 dark:text-emerald-400">
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden />
                {t('discoveryCheckDone')}
              </span>
            ) : checkLoading ? (
              <span className="text-[11px] text-fg-faint">…</span>
            ) : (
              <span className="text-[11px] text-fg-faint">+15 XP</span>
            )}
          </div>

          {checkError ? <p className="mt-2 text-xs text-red-700 dark:text-red-300">{checkError}</p> : null}

          {checkData && !alreadyChecked ? (
            <>
              <p className="mt-2 text-sm font-medium text-fg">
                {checkData.kind === 'tradition_link'
                  ? t('checkPromptTradition')
                  : checkData.kind === 'relation_kind' && checkData.targetPassageKey
                    ? t('checkPromptRelation', { reference: passageReference(checkData.targetPassageKey) })
                    : t('checkPromptCorpus')}
              </p>

              <div className="mt-3 grid gap-2 sm:grid-cols-2">
                {checkData.options.map((opt) => {
                  const isSelected = selectedChoice === opt.id;
                  const revealed = Boolean(checkResult) || selectedChoice !== null;
                  const correctValue =
                    checkData.kind === 'relation_kind'
                      ? checkResult?.reveal.edgeKind
                      : checkResult?.reveal.targetTextId;
                  const isCorrectOption = Boolean(correctValue) && correctValue === opt.value;
                  const isWrongSelected = revealed && isSelected && !isCorrectOption;
                  const isDim = revealed && !isCorrectOption && !isSelected;

                  return (
                    <button
                      key={opt.id}
                      type="button"
                      disabled={revealed || checkLoading}
                      onClick={() => void handleSelectOption(opt.id, opt.value)}
                      className={cn(
                        'flex items-center justify-between rounded-xl border px-3.5 py-2.5 text-start text-sm transition-all',
                        !revealed && 'border-line bg-raised hover:border-accent/60 hover:bg-panel',
                        revealed && isCorrectOption && 'border-emerald-500 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200',
                        isWrongSelected && 'border-red-400 bg-red-500/10 text-red-800 dark:text-red-200',
                        isDim && 'border-line/60 bg-panel/30 opacity-60'
                      )}
                    >
                      <span>
                        {checkData.kind === 'relation_kind'
                          ? describeEdge({ kind: opt.value as 'quotation' | 'allusion' | 'alignment' | 'shared-theme' }, t)
                          : getTextLabel(opt.value as TextId)}
                      </span>
                      {revealed && isCorrectOption ? (
                        <Check className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden />
                      ) : null}
                    </button>
                  );
                })}
              </div>

              {checkResult ? (
                <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-line bg-raised px-3.5 py-2.5 text-xs text-fg-muted" aria-live="polite" role="status">
                  <span className="font-medium text-fg">
                    {checkResult.correct ? t('checkCorrect') : t('checkReveal')}
                  </span>
                  {checkData.targetPassageKey ? (
                    <span>
                      {passageReference(checkData.targetPassageKey)}
                      {checkData.edgeKind ? ` · ${describeEdge({ kind: checkData.edgeKind, theme: checkData.theme }, t)}` : ''}
                    </span>
                  ) : null}
                  {checkData.provenance ? (
                    <SourceBadge source={checkData.provenance as DisplaySource} />
                  ) : null}
                </div>
              ) : null}
            </>
          ) : alreadyChecked ? (
            <p className="mt-2 text-xs text-fg-muted">{t('discoveryCheckDone')}</p>
          ) : null}
        </section>
      ) : null}

      {/* Personal Takeaway ("Your Own Understanding") */}
      <section className="rounded-2xl border border-line bg-panel/40 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label
            htmlFor="walk-takeaway-note"
            className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-fg-muted"
          >
            <PenLine className="h-3.5 w-3.5" aria-hidden />
            {t('takeawayHeading')}
          </label>
          {gamifiedMode && !activeNode.note ? (
            <span className="text-[11px] text-fg-faint">+20 XP</span>
          ) : null}
        </div>
        <p className="mt-1 text-xs text-fg-muted">{t('takeawayPrompt')}</p>
        <textarea
          id="walk-takeaway-note"
          value={draftNote}
          onChange={(e) => setDraftNote(e.target.value)}
          maxLength={2000}
          rows={3}
          placeholder={t('takeawayPlaceholder')}
          className="mt-2.5 w-full rounded-xl border border-line bg-raised p-3 text-sm text-fg outline-none transition-colors focus:border-accent"
        />
        <div className="mt-2.5 flex items-center gap-2">
          <button
            type="button"
            disabled={savingNote || draftNote.trim() === (activeNode.note ?? '').trim()}
            onClick={() => void handleSaveTakeaway()}
            className="btn btn-primary px-3.5 py-1.5 text-xs"
          >
            {savingNote ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : t('saveTakeaway')}
          </button>
          {savedNoteFlash ? (
            <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-600 dark:text-emerald-400">
              <Check className="h-3.5 w-3.5" aria-hidden />
              {t('noteSaved')}
            </span>
          ) : null}
        </div>
      </section>

      {/* Bottom Step Navigation */}
      <div className="flex items-center justify-between gap-3 pt-1">
        <button
          type="button"
          onClick={goPrev}
          disabled={safeIndex === 0}
          className="btn btn-secondary text-xs"
        >
          <ArrowLeft className="h-4 w-4 rtl:rotate-180" aria-hidden />
          {t('walkPrev')}
        </button>

        <button type="button" onClick={goNext} className="btn btn-primary text-xs">
          {safeIndex < ordered.length - 1 ? t('walkNext') : t('walkFinish')}
          <ArrowRight className="h-4 w-4 rtl:rotate-180" aria-hidden />
        </button>
      </div>
    </div>
  );
}
