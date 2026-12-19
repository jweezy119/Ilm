'use client';

import { useEffect, useState, type CSSProperties } from 'react';
import { Minus, Plus, RotateCcw } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { cn } from '@/lib/utils';

export type ReadingScale = 'sm' | 'md' | 'lg' | 'xl';
export type ReadingLeading = 'snug' | 'normal' | 'loose';

const LEADING_KEY = 'ilm-reading-leading';
const LEADING_VALUES: readonly ReadingLeading[] = ['snug', 'normal', 'loose'];

export const READING_LEADING_STYLE: Record<ReadingLeading, CSSProperties> = {
  snug: { lineHeight: 1.35 },
  normal: { lineHeight: 1.65 },
  loose: { lineHeight: 1.9 },
};

function readStoredLeading(): ReadingLeading {
  if (typeof window === 'undefined') return 'normal';
  try {
    const raw = window.localStorage.getItem(LEADING_KEY) as ReadingLeading | null;
    if (raw && LEADING_VALUES.includes(raw)) return raw;
  } catch {
    // Storage unavailable
  }
  return 'normal';
}

const STORAGE_KEY = 'ilm-reading-scale';
const SCALES: readonly ReadingScale[] = ['sm', 'md', 'lg', 'xl'];

export const READING_SCALE_TEXT: Record<ReadingScale, { translation: string; original: string; label: string }> = {
  sm: { translation: 'text-[14px] leading-relaxed', original: 'text-lg leading-loose', label: 'Small' },
  md: { translation: 'text-[16px] leading-relaxed', original: 'text-xl leading-loose', label: 'Default' },
  lg: { translation: 'text-[18px] leading-relaxed', original: 'text-2xl leading-[2.15]', label: 'Large' },
  xl: { translation: 'text-[21px] leading-relaxed', original: 'text-3xl leading-[2.2]', label: 'Extra Large' },
};

const listeners = new Set<(scale: ReadingScale) => void>();
let currentScale: ReadingScale = 'md';

function readStoredScale(): ReadingScale {
  if (typeof window === 'undefined') return 'md';
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY) as ReadingScale | null;
    if (raw && SCALES.includes(raw)) return raw;
  } catch {
    // Storage unavailable
  }
  return 'md';
}

function setGlobalScale(next: ReadingScale) {
  currentScale = next;
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // Storage unavailable
    }
  }
  for (const fn of listeners) fn(next);
}

export function useReadingScale() {
  const [scale, setScale] = useState<ReadingScale>(currentScale);

  useEffect(() => {
    const initial = readStoredScale();
    currentScale = initial;
    setScale(initial);
    listeners.add(setScale);
    return () => {
      listeners.delete(setScale);
    };
  }, []);

  const idx = SCALES.indexOf(scale);
  return {
    scale,
    classes: READING_SCALE_TEXT[scale],
    canDecrease: idx > 0,
    canIncrease: idx < SCALES.length - 1,
    decrease: () => {
      if (idx > 0) setGlobalScale(SCALES[idx - 1]);
    },
    increase: () => {
      if (idx < SCALES.length - 1) setGlobalScale(SCALES[idx + 1]);
    },
    reset: () => setGlobalScale('md'),
  };
}

export function useReadingLeading() {
  const [leading, setLeading] = useState<ReadingLeading>('normal');

  useEffect(() => {
    setLeading(readStoredLeading());
  }, []);

  const change = (next: ReadingLeading) => {
    setLeading(next);
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(LEADING_KEY, next);
      } catch {
        // Storage unavailable
      }
    }
  };

  return { leading, setLeading: change };
}

/** A compact line-height control; font size stays with ReadingComfortBar. */
export function ReadingLeadingBar({
  value,
  onChange,
}: {
  value: ReadingLeading;
  onChange: (next: ReadingLeading) => void;
}) {
  const t = useTranslations('reading');
  const options: Array<{ value: ReadingLeading; key: 'readingLineHeightSnug' | 'readingLineHeightNormal' | 'readingLineHeightLoose' }> = [
    { value: 'snug', key: 'readingLineHeightSnug' },
    { value: 'normal', key: 'readingLineHeightNormal' },
    { value: 'loose', key: 'readingLineHeightLoose' },
  ];

  return (
    <div
      role="group"
      aria-label={t('readingLineHeight')}
      className="inline-flex items-center gap-0.5 rounded-full border border-line bg-panel/70 p-0.5 text-[11px]"
    >
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          onClick={() => onChange(option.value)}
          aria-pressed={value === option.value}
          className={cn(
            'rounded-full px-2 py-1 transition-colors',
            value === option.value ? 'bg-accent-soft text-accent' : 'text-fg-muted hover:bg-bg hover:text-fg'
          )}
        >
          {t(option.key)}
        </button>
      ))}
    </div>
  );
}

/**
 * Compact persisted A- / A+ reading comfort control for /read and /passage.
 */
export function ReadingComfortBar({ className }: { className?: string }) {
  const t = useTranslations('reading');
  const { scale, canDecrease, canIncrease, decrease, increase, reset } = useReadingScale();

  return (
    <div
      role="group"
      aria-label={t('readingTextSize')}
      className={cn(
        'inline-flex items-center gap-1 rounded-full border border-line bg-panel/70 px-1.5 py-0.5 text-xs',
        className
      )}
    >
      <button
        type="button"
        onClick={decrease}
        disabled={!canDecrease}
        aria-label={t('readingDecreaseText')}
        title={t('readingDecreaseText')}
        className="grid h-6 w-6 place-items-center rounded-full text-fg-muted transition-colors hover:bg-bg hover:text-fg disabled:opacity-35"
      >
        <Minus className="h-3 w-3" aria-hidden />
      </button>
      <span
        className="min-w-[2.25rem] text-center font-mono text-[11px] text-fg-muted"
        title={
          scale === 'sm'
            ? t('readingScaleSmall')
            : scale === 'lg'
              ? t('readingScaleLarge')
              : scale === 'xl'
                ? t('readingScaleXL')
                : t('readingScaleDefault')
        }
      >
        A{scale === 'sm' ? '−' : scale === 'lg' ? '+' : scale === 'xl' ? '++' : ''}
      </span>
      <button
        type="button"
        onClick={increase}
        disabled={!canIncrease}
        aria-label={t('readingIncreaseText')}
        title={t('readingIncreaseText')}
        className="grid h-6 w-6 place-items-center rounded-full text-fg-muted transition-colors hover:bg-bg hover:text-fg disabled:opacity-35"
      >
        <Plus className="h-3 w-3" aria-hidden />
      </button>
      {scale !== 'md' ? (
        <button
          type="button"
          onClick={reset}
          aria-label={t('readingResetText')}
          title={t('readingResetText')}
          className="grid h-6 w-6 place-items-center rounded-full text-fg-faint transition-colors hover:bg-bg hover:text-fg"
        >
          <RotateCcw className="h-3 w-3" aria-hidden />
        </button>
      ) : null}
    </div>
  );
}
