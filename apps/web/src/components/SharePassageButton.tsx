'use client';

import { useCallback, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Check, Share2 } from 'lucide-react';

/**
 * A quiet share control for the chapter currently open in the Reading Room.
 *
 * It is deliberately icon-only: reading mode should not gain a toolbar of
 * labels. The button uses the OS share sheet when available and otherwise falls
 * back to copying the URL, so it works on desktop where Web Share is absent.
 * Cancelling the sheet is not a failure.
 */
export function SharePassageButton({
  text,
  title,
}: {
  text?: string;
  title?: string;
}) {
  const t = useTranslations('share');
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');

  const share = useCallback(async () => {
    const url = window.location.href;
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: title ?? 'Ilm', text: text ?? '', url });
        return;
      } catch (caught) {
        if ((caught as Error)?.name === 'AbortError') return;
        // A rejected sheet falls through to the clipboard.
      }
    }

    try {
      await navigator.clipboard.writeText(url);
      setState('copied');
      setTimeout(() => setState('idle'), 1800);
    } catch {
      setState('failed');
    }
  }, [text, title]);

  const label = state === 'copied' ? t('copied') : state === 'failed' ? t('failed') : t('open');
  const accessibleLabel = title ? `${label}: ${title}` : label;

  return (
    <button
      type="button"
      onClick={() => void share()}
      aria-label={accessibleLabel}
      title={label}
      className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-line bg-panel/70 text-fg-muted transition-colors hover:bg-panel hover:text-fg"
    >
      {state === 'copied' ? <Check className="h-4 w-4 text-accent" /> : <Share2 className="h-4 w-4" />}
    </button>
  );
}