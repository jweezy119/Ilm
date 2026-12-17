'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { Check, Copy, KeyRound, Loader2 } from 'lucide-react';
import type { LicenseInfo } from '@ilm/shared';
import { api, ApiError } from '@/lib/api';
import { track } from '@/lib/events';

/**
 * Self-serve free developer key.
 *
 * The key is returned once and shown once; the buyer can activate it on this
 * device for Library sync or copy it for an app. No account, no email, no
 * Square subscription. The API enforces the 500-call monthly quota; this form
 * only collects the result and the consent to activate it here.
 */
export function FreeApiKeyForm({ onActivated }: { onActivated?: (license: LicenseInfo) => void }) {
  const t = useTranslations('pricing');
  const [busy, setBusy] = useState(false);
  const [activating, setActivating] = useState(false);
  const [rawKey, setRawKey] = useState<string | null>(null);
  const [activated, setActivated] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const issue = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await api.claimFreeDevKey();
      setRawKey(result.rawKey);
      track('free_key_claimed');
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : t('freeApiError'));
    } finally {
      setBusy(false);
    }
  };

  const activate = async () => {
    if (!rawKey || activating) return;
    setActivating(true);
    setError(null);
    try {
      const result = await api.activateLicense(rawKey);
      setActivated(true);
      onActivated?.(result.license);
      track('free_key_activated');
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : t('freeApiError'));
    } finally {
      setActivating(false);
    }
  };

  const copy = async () => {
    if (!rawKey) return;
    try {
      await navigator.clipboard.writeText(rawKey);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard unavailable; the key is still selectable.
    }
  };

  return (
    <form onSubmit={issue} className="mt-4 rounded-xl border border-dashed border-line bg-bg/60 p-3">
      <div className="flex items-start gap-2">
        <KeyRound className="mt-0.5 h-4 w-4 shrink-0 text-accent" aria-hidden />
        <div>
          <p className="text-sm font-medium text-fg">{t('freeApiTitle')}</p>
          <p className="mt-0.5 text-xs text-fg-muted">{t('freeApiBody')}</p>
        </div>
      </div>

      {rawKey ? (
        <div className="mt-3">
          <code className="block break-all rounded-lg border border-line bg-panel px-3 py-2 font-mono text-xs text-fg">
            {rawKey}
          </code>
          <div className="mt-2 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void copy()}
              className="btn btn-secondary h-8 justify-center px-3 text-xs"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden /> : <Copy className="h-3.5 w-3.5" aria-hidden />}
              {copied ? t('freeApiCopied') : t('freeApiCopy')}
            </button>
            <button
              type="button"
              onClick={() => void activate()}
              disabled={activating || activated}
              className="btn btn-primary h-8 justify-center px-3 text-xs"
            >
              {activating ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : activated ? (
                <Check className="h-3.5 w-3.5" />
              ) : (
                <KeyRound className="h-3.5 w-3.5" />
              )}
              {activated ? t('freeApiActivated') : activating ? t('freeApiActivating') : t('freeApiActivateHere')}
            </button>
          </div>
          <p className="mt-2 text-[11px] text-fg-faint">{t('freeApiStoreKey')}</p>
        </div>
      ) : (
        <button
          type="submit"
          disabled={busy}
          className="btn btn-primary mt-3 h-9 w-full justify-center text-xs"
        >
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <KeyRound className="h-3.5 w-3.5" aria-hidden />}
          {busy ? t('freeApiIssuing') : t('freeApiCta')}
        </button>
      )}

      {error ? <p className="mt-2 text-xs text-amber-700 dark:text-amber-300">{error}</p> : null}
    </form>
  );
}