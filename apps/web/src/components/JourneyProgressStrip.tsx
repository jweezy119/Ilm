'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { Award, BookOpen, CalendarDays, ChevronDown, ChevronUp, Sparkles } from 'lucide-react';
import { BADGE_IDS, getExplorerTier } from '@/lib/journey-gamification';
import { TEXT_IDS, cn } from '@/lib/utils';
import { useGamificationStore } from '@/store';
import { useGamificationSummary } from '@/lib/use-journey-progress';

/**
 * Compact explorer progress bar for `/journeys`.
 *
 * Shows device-local reading progress (tier, XP, daily streak, traditions explored,
 * and milestone badges) alongside a one-click Gamified / Scholarly mode switch.
 */
export function JourneyProgressStrip() {
  const t = useTranslations('journeys');
  const gamifiedMode = useGamificationStore((s) => s.gamifiedMode);
  const setGamifiedMode = useGamificationStore((s) => s.setGamifiedMode);
  const storeXp = useGamificationStore((s) => s.xp);
  const storeBadges = useGamificationStore((s) => s.unlockedBadges);
  const corporaExplored = useGamificationStore((s) => s.corporaExplored);
  const { summary } = useGamificationSummary();

  const [showBadges, setShowBadges] = useState(false);

  if (!gamifiedMode) {
    return (
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-panel/40 px-4 py-3 text-xs">
        <span className="text-fg-muted">{t('scholarlyModeNotice')}</span>
        <button
          type="button"
          onClick={() => setGamifiedMode(true)}
          className="btn btn-secondary px-3 py-1.5 text-xs"
        >
          <Sparkles className="h-3.5 w-3.5 text-accent" aria-hidden />
          {t('enableGamified')}
        </button>
      </div>
    );
  }

  const xp = summary?.xp ?? storeXp;
  const daysVisited = summary?.daysVisitedThisWeek ?? 0;
  const badges = summary?.badges ?? storeBadges;
  const tierInfo = getExplorerTier(xp);
  const unlockedSet = new Set(badges);

  return (
    <section
      aria-label={t('progressStripLabel')}
      className="mb-6 rounded-2xl border border-line bg-panel/40 p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-accent-soft px-3 py-1 text-xs font-semibold text-accent">
            <Sparkles className="h-3.5 w-3.5" aria-hidden />
            {t(`tier_${tierInfo.tier.id}`)}
          </span>

          <span className="font-mono text-xs font-medium tabular-nums text-fg">
            {xp} XP
            {tierInfo.tier.nextXp !== null ? (
              <span className="text-fg-faint"> / {tierInfo.tier.nextXp}</span>
            ) : null}
          </span>

          <span className="inline-flex items-center gap-1 text-xs text-fg-muted">
            <CalendarDays className="h-3.5 w-3.5 text-fg-faint" aria-hidden />
            {t('daysVisited', { count: daysVisited })}
          </span>

          <span className="inline-flex items-center gap-1 text-xs text-fg-muted">
            <BookOpen className="h-3.5 w-3.5 text-fg-faint" aria-hidden />
            {t('traditionsExplored', { count: corporaExplored.length, total: TEXT_IDS.length })}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowBadges((v) => !v)}
            aria-expanded={showBadges}
            className="btn btn-secondary px-2.5 py-1.5 text-xs"
          >
            <Award className="h-3.5 w-3.5 text-accent" aria-hidden />
            {t('milestonesCount', { count: badges.length, total: BADGE_IDS.length })}
            {showBadges ? (
              <ChevronUp className="h-3.5 w-3.5" aria-hidden />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" aria-hidden />
            )}
          </button>

          <button
            type="button"
            onClick={() => setGamifiedMode(false)}
            className="btn btn-ghost px-2.5 py-1.5 text-xs"
          >
            {t('switchToScholarly')}
          </button>
        </div>
      </div>

      {/* Tier XP progress bar */}
      <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-line/60">
        <div
          className="h-full rounded-full bg-accent transition-[width] duration-300 ease-out"
          style={{ width: `${Math.round(tierInfo.progressRatio * 100)}%` }}
        />
      </div>

      {showBadges ? (
        <ul className="animate-step-in mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {BADGE_IDS.map((badgeId) => {
            const unlocked = unlockedSet.has(badgeId);
            return (
              <li
                key={badgeId}
                className={cn(
                  'flex items-start gap-2.5 rounded-xl border p-3 text-xs transition-colors',
                  unlocked
                    ? 'border-accent/30 bg-accent-soft/25 text-fg'
                    : 'border-line bg-raised/60 text-fg-muted opacity-70'
                )}
              >
                <Award
                  className={cn('mt-0.5 h-4 w-4 shrink-0', unlocked ? 'text-accent' : 'text-fg-faint')}
                  aria-hidden
                />
                <div className="min-w-0">
                  <p className="font-medium">{t(`badge_${badgeId}`)}</p>
                  <p className="mt-0.5 text-[11px] text-fg-muted">{t(`badgeDesc_${badgeId}`)}</p>
                </div>
              </li>
            );
          })}
        </ul>
      ) : null}
    </section>
  );
}
