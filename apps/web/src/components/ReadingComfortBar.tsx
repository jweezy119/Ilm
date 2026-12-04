'use client';

import { useEffect, useState } from 'react';
import { Minus, Plus, RotateCcw } from 'lucide-react';
import { cn } from '@/lib/utils';

export type ReadingScale = 'sm' | 'md' | 'lg' | 'xl';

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

/**
 * Compact persisted A- / A+ reading comfort control for /read and /passage.
 */
export function ReadingComfortBar({ className }: { className?: string }) {
  const { scale, classes, canDecrease, canIncrease, decrease, increase, reset } = useReadingScale();

  return (
    <div
      role="group"
      aria-label="Reading text size"
      className={cn(
        'inline-flex items-center gap-1 rounded-full border border-line bg-panel/70 px-1.5 py-0.5 text-xs',
        className
      )}
    >
      <button
        type="button"
        onClick={decrease}
        disabled={!canDecrease}
        aria-label="Decrease text size"
        title="Smaller text"
        className="grid h-6 w-6 place-items-center rounded-full text-fg-muted transition-colors hover:bg-bg hover:text-fg disabled:opacity-35"
      >
        <Minus className="h-3 w-3" aria-hidden />
      </button>
      <span className="min-w-[2.25rem] text-center font-mono text-[11px] text-fg-muted" title={classes.label}>
        A{scale === 'sm' ? '−' : scale === 'lg' ? '+' : scale === 'xl' ? '++' : ''}
      </span>
      <button
        type="button"
        onClick={increase}
        disabled={!canIncrease}
        aria-label="Increase text size"
        title="Larger text"
        className="grid h-6 w-6 place-items-center rounded-full text-fg-muted transition-colors hover:bg-bg hover:text-fg disabled:opacity-35"
      >
        <Plus className="h-3 w-3" aria-hidden />
      </button>
      {scale !== 'md' ? (
        <button
          type="button"
          onClick={reset}
          aria-label="Reset text size"
          title="Reset to default size"
          className="grid h-6 w-6 place-items-center rounded-full text-fg-faint transition-colors hover:bg-bg hover:text-fg"
        >
          <RotateCcw className="h-3 w-3" aria-hidden />
        </button>
      ) : null}
    </div>
  );
}
