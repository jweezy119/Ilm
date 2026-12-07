'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { Check, Copy, KeyRound, Loader2, ShieldCheck } from 'lucide-react';
import type { LicenseInfo } from '@ilm/shared';
import { api, ApiError } from '@/lib/api';

/**
 * Self-serve key for a Square subscription.
 *
 * The key is returned once and never stored in plaintext, so the buyer is told
 * plainly to keep it. The subscription id is the one Square shows on the
 * receipt and the confirmation page.
 */
export function ClaimKeyForm({ onActivated }: { onActivated?: (license: LicenseInfo) => void }) {
  const tc = useTranslations('claim');
  const [subscriptionId, setSubscriptionId] = useState('');
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [rawKey, setRawKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [activating, setActivating] = useState(false);
  const [activated, setActivated] = useState(false);

  const activate = async () => {
    if (!rawKey || activating || activated) return;
    setActivating(true);
    setError(null);
    try {
      const result = await api.activateLicense(rawKey);
      setActivated(true);
      onActivated?.(result.license);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : tc('claimFailed'));
    } finally {
      setActivating(false);
    }
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!subscriptionId.trim() || !email.trim() || busy) return;

    setBusy(true);
    setError(null);
    try {
      const result = await api.claimLicense({
        subscriptionId: subscriptionId.trim(),
        email: email.trim(),
      });
      setRawKey(result.rawKey);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : tc('claimFailed'));
    } finally {
      setBusy(false);
    }
  };

  const copy = async () => {
    if (!rawKey) return;
    try {
      await navigator.clipboard.writeText(rawKey);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard unavailable.
    }
  };

  const field =
    'h-10 w-full rounded-lg border border-line bg-bg px-3 text-sm text-fg outline-none focus:border-accent';

  return (
    <section className="mt-8 rounded-2xl border border-line bg-panel/40 p-5">
      <h2 className="flex items-center gap-2 text-base font-semibold">
        <KeyRound className="h-4 w-4 text-accent" aria-hidden />
        {tc('title')}
      </h2>
      <p className="mt-1 text-xs text-fg-muted">{tc('body')}</p>

      {rawKey ? (
        <div className="mt-4 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4">
          <p className="text-xs font-medium uppercase tracking-wider text-emerald-800 dark:text-emerald-300">
            {tc('yourKey')}
          </p>
          <div className="mt-2 flex flex-col gap-2 sm:flex-row sm:items-center">
            <code className="min-w-0 flex-1 break-all rounded-lg border border-emerald-500/30 bg-bg px-3 py-2 font-mono text-xs">
              {rawKey}
            </code>
            <button type="button" onClick={() => void copy()} className="btn btn-secondary h-9 shrink-0">
              {copied ? <Check className="h-4 w-4 text-emerald-600" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />}
              {copied ? tc('copied') : tc('copy')}
            </button>
            <button type="button" onClick={() => void activate()} disabled={activating || activated} className="btn btn-primary h-9 shrink-0">
              {activating ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
              ) : activated ? (
                <Check className="h-4 w-4" aria-hidden />
              ) : (
                <ShieldCheck className="h-4 w-4" aria-hidden />
              )}
              {activated ? tc('activated') : tc('activateHere')}
            </button>
          </div>
          <p className="mt-2 text-xs text-emerald-800/80 dark:text-emerald-300/80">{tc('storeKey')}</p>
        </div>
      ) : (
        <form onSubmit={(event) => void submit(event)} className="mt-4 grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
          <input
            value={subscriptionId}
            onChange={(event) => setSubscriptionId(event.target.value)}
            placeholder={tc('subPlaceholder')}
            aria-label={tc('subPlaceholder')}
            className={field}
          />
          <input
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder={tc('emailPlaceholder')}
            aria-label={tc('emailPlaceholder')}
            className={field}
          />
          <button
            type="submit"
            disabled={busy || !subscriptionId.trim() || !email.trim()}
            className="btn btn-primary h-10 justify-center"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <KeyRound className="h-4 w-4" aria-hidden />}
            {tc('claimButton')}
          </button>
        </form>
      )}

      {error ? (
        <p className="mt-2 text-xs text-amber-700 dark:text-amber-300">{error}</p>
      ) : null}

      {!rawKey ? (
        <p className="mt-3 text-[11px] text-fg-faint">
          {tc('cannotFind')}{' '}
          <a href="mailto:jay@pabandi.com" className="underline underline-offset-4">jay@pabandi.com</a>
        </p>
      ) : null}
    </section>
  );
}
