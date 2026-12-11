'use client';

import { useEffect, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { ArrowLeft, ArrowRight, Search, Sparkles, X } from 'lucide-react';
import { Link } from '@/i18n/navigation';
import { getShortcutLabel } from '@/lib/quick-jump';

const DISMISS_KEY = 'ilm-first-run-dismissed-v1';

const FLAGSHIP_SAVANT_HREF =
  '/savant?scope=eastern-enoch&q=Find%20every%20indirect%20metaphor%20or%20teaching%20praising%20silence%20and%20restraint%20without%20using%20the%20word%20silence';

/**
 * Task-based first-run invitation.
 *
 * Replaces multi-step tour carousels with one focused, high-value invitation:
 * jump straight into a flagship "RAG Fails Here" Whole-Canon Deep Read or run
 * an instant primary-source search, with an always-visible Skip control.
 */
export function FirstRunInvitation({
  onRunSampleSearch,
}: {
  onRunSampleSearch: (term: string) => void;
}) {
  const t = useTranslations('onboarding');
  const locale = useLocale();
  const isRtl = locale === 'ar' || locale === 'he';
  const [dismissed, setDismissed] = useState(false);
  const [shortcut, setShortcut] = useState<'⌘K' | 'Ctrl+K'>('Ctrl+K');

  useEffect(() => {
    setShortcut(getShortcutLabel());
    try {
      if (window.localStorage.getItem(DISMISS_KEY) === '1') {
        setDismissed(true);
      }
    } catch {
      // Ignore storage restrictions.
    }
  }, []);

  if (dismissed) return null;

  const DirectionArrow = isRtl ? ArrowLeft : ArrowRight;

  function skip() {
    setDismissed(true);
    try {
      window.localStorage.setItem(DISMISS_KEY, '1');
    } catch {
      // Ignore storage restrictions.
    }
  }

  return (
    <section
      aria-label={t('regionLabel')}
      className="glass-surface relative mt-6 overflow-hidden rounded-2xl border border-line p-4 sm:p-5"
    >
      {/* Subtle top accent hairline */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 h-0.5 bg-accent/60"
      />

      <div className="flex items-start justify-between gap-3">
        <div className="space-y-1">
          <p className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-accent">
            <Sparkles className="h-3.5 w-3.5" aria-hidden />
            {t('eyebrow')}
          </p>
          <h2 className="text-sm font-semibold text-fg sm:text-base">{t('headline')}</h2>
          <p className="text-xs leading-relaxed text-fg-muted">{t('body')}</p>
        </div>

        <button
          type="button"
          onClick={skip}
          className="inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-fg-faint transition-colors hover:bg-panel hover:text-fg"
          aria-label={t('skipAria')}
        >
          <span>{t('skip')}</span>
          <X className="h-3.5 w-3.5" aria-hidden />
        </button>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2.5">
        <Link
          href={FLAGSHIP_SAVANT_HREF}
          className="btn btn-primary inline-flex items-center gap-2 text-xs"
        >
          <Sparkles className="h-3.5 w-3.5" aria-hidden />
          <span>{t('primaryCta')}</span>
          <DirectionArrow className="h-3.5 w-3.5" aria-hidden />
        </Link>

        <button
          type="button"
          onClick={() => onRunSampleSearch(t('sampleTerm'))}
          className="btn btn-secondary inline-flex items-center gap-1.5 text-xs"
        >
          <Search className="h-3.5 w-3.5" aria-hidden />
          <span>{t('secondaryCta')}</span>
        </button>

        <span className="ms-auto hidden items-center gap-1.5 text-xs text-fg-faint sm:inline-flex">
          <span>{t('shortcutHint')}</span>
          <kbd
            dir="ltr"
            className="rounded border border-line bg-bg px-1.5 py-0.5 font-mono text-xs text-fg-muted"
          >
            {shortcut}
          </kbd>
        </span>
      </div>
    </section>
  );
}
