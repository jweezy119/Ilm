'use client';

import { useState } from 'react';
import { BookOpen, ChevronDown, ChevronUp, Loader2 } from 'lucide-react';
import { Link } from '@/i18n/navigation';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';

/**
 * Collapsible inline surrounding-verse context window (±N verses) so readers
 * never have to read a single verse pulled out of its literary context.
 */
export function PassageContextDrawer({
  passageKey,
  windowSize = 3,
  compact = false,
}: {
  passageKey: string;
  windowSize?: number;
  compact?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [data, setData] = useState<Awaited<ReturnType<typeof api.passageContext>> | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function toggle() {
    if (open) {
      setOpen(false);
      return;
    }
    setOpen(true);
    if (data || loading) return;
    setLoading(true);
    setError(null);
    try {
      const res = await api.passageContext(passageKey, windowSize);
      setData(res);
    } catch {
      setError('Could not load surrounding verses.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className={compact ? 'mt-1.5' : 'mt-4'}>
      <button
        type="button"
        onClick={() => void toggle()}
        aria-expanded={open}
        className={cn(
          'inline-flex items-center gap-1.5 rounded-lg border border-line bg-panel/60 text-fg-muted transition-colors hover:border-accent hover:text-accent',
          compact ? 'px-2 py-0.5 text-[11px]' : 'px-3 py-1.5 text-xs font-medium'
        )}
      >
        <BookOpen className={compact ? 'h-3 w-3' : 'h-3.5 w-3.5'} aria-hidden />
        <span>{open ? 'Hide surrounding context' : `Surrounding context (±${windowSize})`}</span>
        {open ? <ChevronUp className="h-3 w-3" aria-hidden /> : <ChevronDown className="h-3 w-3" aria-hidden />}
      </button>

      {open ? (
        <div className="mt-2 rounded-xl border border-line bg-panel/40 p-3 text-xs leading-relaxed">
          {loading ? (
            <p className="flex items-center gap-2 text-fg-muted">
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
              Loading surrounding verses…
            </p>
          ) : error ? (
            <p className="text-red-700 dark:text-red-300">{error}</p>
          ) : data ? (
            <ol className="space-y-2">
              {data.verses.map((v) => (
                <li
                  key={v.passageKey}
                  className={cn(
                    'rounded-lg px-2.5 py-1.5',
                    v.isFocal
                      ? 'border border-accent/30 bg-accent-soft/40 text-fg'
                      : 'text-fg-muted hover:bg-panel/80'
                  )}
                >
                  <Link
                    href={`/passage/${v.passageKey.split(':').map(encodeURIComponent).join('/')}`}
                    className="me-2 font-mono text-[11px] font-semibold text-accent hover:underline"
                  >
                    v.{v.verse}
                  </Link>
                  <span>{v.translation}</span>
                </li>
              ))}
            </ol>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
