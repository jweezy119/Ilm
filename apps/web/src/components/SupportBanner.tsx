'use client';

import { Heart } from 'lucide-react';
import { Link } from '@/i18n/navigation';
import { supportUrl } from '@/lib/support';

/**
 * Quiet, non-intrusive footer note shown beneath substantive results (/ask, /compare, /figures).
 * Only appears when a support link is configured, keeping the reading experience ad-free.
 */
export function SupportBanner({ className = '' }: { className?: string }) {
  if (!supportUrl()) return null;

  return (
    <aside
      aria-label="Support Ilm"
      className={`mt-8 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-panel/40 px-4 py-3 text-xs text-fg-muted print:hidden ${className}`}
    >
      <p className="flex items-center gap-2">
        <Heart className="h-3.5 w-3.5 shrink-0 text-accent" aria-hidden />
        <span>
          Ilm is free, open-source (AGPL-3.0), and ad-free — no generated commentary, only primary sources.
        </span>
      </p>
      <div className="flex items-center gap-4">
        <Link
          href="/pricing"
          className="font-medium text-fg hover:text-accent hover:underline underline-offset-4"
        >
          Scholar &amp; API
        </Link>
        <Link
          href="/support"
          className="font-medium text-accent underline-offset-4 hover:underline"
        >
          Support hosting →
        </Link>
      </div>
    </aside>
  );
}
