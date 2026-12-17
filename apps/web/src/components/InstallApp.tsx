'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Download, X } from 'lucide-react';
import { useSearchStore } from '@/store';
import { track } from '@/lib/events';

/** Chromium's beforeinstallprompt is not in the DOM typings. */
interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const VISIT_COUNT_KEY = 'ilm-visit-count';
const VISIT_COUNTED_SESSION_KEY = 'ilm-visit-counted';

/**
 * Offer install only when the browser says it can be installed AND the reader
 * has engaged meaningfully (a returning visit or at least one search).
 *
 * The event is browser-owned and fires early in the page lifecycle, so the
 * listener must stay mounted from initial load even while the toast itself is
 * deferred. Rendering as a slim fixed toast avoids shifting the hero layout.
 */
export function InstallApp() {
  const t = useTranslations('install');
  const [prompt, setPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const [returningVisit, setReturningVisit] = useState(false);
  const hasSearchedBefore = useSearchStore((s) => Boolean(s.query) || s.recent.length > 0);

  useEffect(() => {
    try {
      let visits = Number(window.localStorage.getItem(VISIT_COUNT_KEY) ?? '0') || 0;
      if (!window.sessionStorage.getItem(VISIT_COUNTED_SESSION_KEY)) {
        visits += 1;
        window.localStorage.setItem(VISIT_COUNT_KEY, String(visits));
        window.sessionStorage.setItem(VISIT_COUNTED_SESSION_KEY, '1');
      }
      if (visits >= 2) setReturningVisit(true);
    } catch {
      // Storage unavailable (e.g. private browsing); fall back to search engagement.
    }

    const onPrompt = (event: Event) => {
      event.preventDefault();
      setPrompt(event as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      track('install_installed');
      setPrompt(null);
      setDismissed(true);
    };
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  if (!prompt || dismissed || (!returningVisit && !hasSearchedBefore)) return null;

  const install = async () => {
    await prompt.prompt();
    const { outcome } = await prompt.userChoice;
    if (outcome === 'accepted') {
      track('install_accepted');
      setPrompt(null);
    } else {
      setDismissed(true);
    }
  };

  return (
    <div
      role="region"
      aria-label={t('title')}
      className="fixed inset-x-4 bottom-20 z-40 flex items-center gap-3 rounded-xl border border-line bg-raised/95 px-3.5 py-2.5 shadow-lg backdrop-blur sm:inset-x-auto sm:bottom-6 sm:end-6 sm:max-w-sm"
    >
      <div className="min-w-0 flex-1">
        <p className="text-xs font-medium text-fg">{t('title')}</p>
        <p className="mt-0.5 text-[11px] leading-snug text-fg-muted">{t('body')}</p>
      </div>
      <button
        type="button"
        onClick={() => void install()}
        className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-xs font-medium text-accent-fg transition-colors hover:bg-accent-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2"
      >
        <Download className="h-3.5 w-3.5" aria-hidden />
        {t('button')}
      </button>
      <button
        type="button"
        onClick={() => setDismissed(true)}
        className="icon-btn h-7 w-7 shrink-0 text-fg-faint hover:text-fg"
        aria-label={t('dismiss')}
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}
