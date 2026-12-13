'use client';

import { useId, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import type { ScoreSource } from '@ilm/shared';
import { cn } from '@/lib/utils';

/** Theme sources also allow a curator's own assignment, which predates the local engine. */
export type DisplaySource = ScoreSource | 'manual';

/**
 * Where a number came from, shown wherever a score is.
 *
 * One component rather than a conditional at each site, because multiple sources
 * exist (`jev | laya | local | derived | manual`) and a binary check would
 * quietly mislabel a local model as a rule.
 */

/** The word shown on a badge (public export preserved per R2). */
export const SOURCE_WORD: Record<DisplaySource, string> = {
  jev: 'jev',
  laya: 'laya',
  local: 'local',
  derived: 'rule',
  manual: 'manual',
};

/** A sentence, for a place where there is room for one (public export preserved per R2). */
export const SOURCE_SENTENCE: Record<DisplaySource, string> = {
  jev: 'Judged by Jev',
  laya: 'Judged by Laya (System 1 ONNX model)',
  local: 'Judged by a model running on this machine',
  derived: 'Scored by local rules — no model available',
  manual: 'Assigned by a curator',
};

/** Tooltip fallback (public export preserved per R2). */
export const SOURCE_TITLE: Record<DisplaySource, string> = {
  jev: 'Judged by the hosted model',
  laya: 'Judged by Laya, an open-source non-autoregressive System 1 model',
  local: 'Judged by a model running on this machine',
  derived: 'Scored by a deterministic local rule, no model involved',
  manual: 'Assigned by a curator',
};

/**
 * Tappable, keyboard-accessible inline disclosure badge (R2, R8).
 *
 * - Closed state renders only the compact button (no explainer text in DOM,
 *   no portal library, minimal bundle footprint).
 * - Tapping/clicking or pressing Enter/Space toggles a compact inline
 *   `role="region"` naming the exact `source` value.
 * - Pressing Escape closes the disclosure and returns focus to the trigger.
 */
export function SourceBadge({ source, className }: { source: DisplaySource; className?: string }) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const panelId = useId();
  const tWeigh = useTranslations('weigh');

  const explainerText = tWeigh(`source.${source}`);

  return (
    <span className="relative inline-flex items-center">
      <button
        ref={triggerRef}
        type="button"
        data-testid="source-badge"
        aria-expanded={open}
        aria-controls={panelId}
        title={SOURCE_TITLE[source]}
        onClick={() => setOpen((prev) => !prev)}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && open) {
            e.stopPropagation();
            setOpen(false);
            triggerRef.current?.focus();
          }
        }}
        className={cn(
          'cursor-pointer rounded px-1.5 py-0.5 text-[11px] transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent',
          source === 'jev'
            ? 'bg-ilm-100 text-ilm-800 dark:bg-ilm-800 dark:text-ilm-100'
            : source === 'laya'
              ? 'bg-status-ok-bg text-status-ok-fg'
              : source === 'local'
                ? 'bg-status-warn-bg text-status-warn-fg'
                : 'bg-panel text-fg-muted',
          className
        )}
      >
        {SOURCE_WORD[source]}
      </button>

      {open ? (
        <span
          id={panelId}
          role="region"
          aria-label={SOURCE_WORD[source]}
          className="absolute end-0 top-full z-30 mt-1.5 w-60 rounded-xl border border-line bg-raised px-3 py-2 text-start text-[11px] leading-snug text-fg shadow-md"
        >
          {explainerText}
        </span>
      ) : null}
    </span>
  );
}
