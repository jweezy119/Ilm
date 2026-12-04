'use client';

import { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { useLocale } from 'next-intl';
import type { Passage } from '@ilm/shared';
import { cn } from '@/lib/utils';

export function formatCleanQuote(passage: Pick<Passage, 'passageKey' | 'book' | 'chapter' | 'verse' | 'translation'>, origin?: string, locale = 'en'): string {
  const ref = `${passage.book} ${passage.chapter}:${passage.verse}`;
  const path = `/${locale}/passage/${passage.passageKey.split(':').map(encodeURIComponent).join('/')}`;
  const url = origin ? `${origin.replace(/\/$/, '')}${path}` : path;
  return `“${passage.translation.trim()}” — ${ref}\n${url}`;
}

/**
 * Compact 1-tap "Copy clean quote" icon button for search and Cross-Examine cards.
 */
export function CopyQuoteButton({
  passage,
  className,
}: {
  passage: Pick<Passage, 'passageKey' | 'book' | 'chapter' | 'verse' | 'translation'>;
  className?: string;
}) {
  const locale = useLocale();
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    try {
      const origin = typeof window !== 'undefined' ? window.location.origin : '';
      await navigator.clipboard.writeText(formatCleanQuote(passage, origin, locale));
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard API unavailable
    }
  }

  return (
    <button
      type="button"
      onClick={() => void handleCopy()}
      aria-label={copied ? 'Quote copied' : 'Copy clean quote'}
      title={copied ? 'Copied!' : 'Copy clean quote & link'}
      className={cn(
        'grid h-7 w-7 place-items-center rounded-full border border-line bg-raised text-fg-faint transition-colors hover:border-accent hover:text-accent active:scale-95',
        copied && 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
        className
      )}
    >
      {copied ? <Check className="h-3.5 w-3.5" aria-hidden /> : <Copy className="h-3.5 w-3.5" aria-hidden />}
    </button>
  );
}
