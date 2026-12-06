'use client';

import { Suspense, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useLocale } from 'next-intl';
import { Link, useRouter } from '@/i18n/navigation';
import { AlertTriangle, ArrowRight, GitCompareArrows, Loader2, Lock } from 'lucide-react';
import type { Passage } from '@ilm/shared';
import { api, ApiError } from '@/lib/api';
import { Page, PageHeader } from '@/components/Shell';
import { ShareButton } from '@/components/ShareButton';
import { decodeJourneyShare } from '@/lib/journey-export';
import { passagesToBibtex } from '@/lib/share-export';
import { useJourneysStore } from '@/store';
import { getTextChipClass, getTextLabel } from '@/lib/utils';

function SharedInner() {
  const params = useSearchParams();
  const locale = useLocale();
  const router = useRouter();
  const createJourney = useJourneysStore((s) => s.create);

  const token = params.get('data') ?? params.get('import');
  const kind = params.get('kind') === 'collection' ? 'collection' : 'journey';
  const payload = useMemo(() => decodeJourneyShare(token), [token]);

  const [passages, setPassages] = useState<Passage[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);

  useEffect(() => {
    if (!payload) {
      setPassages(null);
      return;
    }
    let cancelled = false;
    api
      .passagesByKeys(payload.keys)
      .then(({ passages: list }) => {
        if (!cancelled) setPassages(list);
      })
      .catch((caught) => {
        if (cancelled) return;
        setPassages([]);
        setError(caught instanceof ApiError ? caught.message : 'Could not load the shared passages.');
      });
    return () => {
      cancelled = true;
    };
  }, [payload]);

  const byKey = useMemo(() => new Map((passages ?? []).map((passage) => [passage.passageKey, passage])), [passages]);
  const ordered = useMemo(
    () => (payload ? payload.keys.map((key) => byKey.get(key)).filter((p): p is Passage => Boolean(p)) : []),
    [payload, byKey]
  );
  const missing = payload ? payload.keys.length - ordered.length : 0;

  // Read the location after mount, not during render: the server has no window
  // and rendering the button only on the client would be a hydration mismatch.
  const [shareUrl, setShareUrl] = useState('');
  useEffect(() => {
    if (token) setShareUrl(window.location.href);
  }, [token]);

  const importJourney = async () => {
    if (!payload || importing) return;
    setImporting(true);
    setError(null);
    try {
      const journey = await createJourney(payload.name, payload.description, payload.keys, payload.notes);
      router.push(`/journeys/${journey.id}`);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Could not import this study set.');
    } finally {
      setImporting(false);
    }
  };

  const copyBibtex = async () => {
    try {
      await navigator.clipboard.writeText(passagesToBibtex(ordered));
    } catch {
      // Clipboard unavailable.
    }
  };

  if (!payload) {
    return (
      <Page>
        <PageHeader title="Shared study set" description="Nothing to open." />
        <p className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          This link is incomplete or malformed. Ask the sender for a fresh one.
        </p>
      </Page>
    );
  }

  return (
    <Page>
      <PageHeader
        title={payload.name}
        description={
          payload.description ??
          `A shared ${kind} of ${payload.keys.length} passages. Read-only: nothing here needs an account.`
        }
        action={
          <div className="flex flex-wrap items-center gap-2">
            {shareUrl ? <ShareButton url={shareUrl} title={payload.name} /> : null}
            <button type="button" onClick={() => void copyBibtex()} disabled={ordered.length === 0} className="btn btn-secondary">
              Copy BibTeX
            </button>
            {payload.keys.length >= 2 && payload.keys.length <= 8 ? (
              <Link href={`/compare?keys=${payload.keys.map(encodeURIComponent).join(',')}`} className="btn btn-secondary">
                <GitCompareArrows className="h-4 w-4" aria-hidden />
                Compare
              </Link>
            ) : null}
            <button type="button" onClick={() => void importJourney()} disabled={importing} className="btn btn-primary">
              {importing ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <ArrowRight className="h-4 w-4" aria-hidden />}
              Import as journey
            </button>
          </div>
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-2 text-xs text-fg-muted">
        <span className="inline-flex items-center gap-1 rounded-full border border-line bg-panel px-2.5 py-0.5 font-medium uppercase tracking-wider">
          <Lock className="h-3 w-3" aria-hidden />
          read-only
        </span>
        <span>{payload.keys.length} passages</span>
        {missing > 0 ? <span className="text-amber-700 dark:text-amber-300">{missing} no longer in the corpus</span> : null}
      </div>

      {error ? (
        <p className="mb-5 flex items-start gap-2 rounded-xl border border-red-300 bg-red-50 p-4 text-sm text-red-800 dark:border-red-800 dark:bg-red-950/50 dark:text-red-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          {error}
        </p>
      ) : null}

      {passages === null ? (
        <div className="flex items-center gap-2 py-6 text-sm text-fg-muted" aria-live="polite" aria-busy="true">
          <Loader2 className="h-4 w-4 animate-spin text-accent" aria-hidden />
          Loading the shared passages…
        </div>
      ) : (
        <ol className="space-y-4">
          {ordered.map((passage, index) => {
            const note = payload.notes?.[passage.passageKey];
            return (
              <li key={passage.passageKey} className="rounded-2xl border border-line bg-panel/40 p-4">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs text-fg-faint">{index + 1}</span>
                    <Link
                      href={`/passage/${passage.passageKey.split(':').map(encodeURIComponent).join('/')}`}
                      className="text-sm font-medium text-accent hover:underline"
                    >
                      {passage.book} {passage.chapter}:{passage.verse}
                    </Link>
                    <span className={getTextChipClass(passage.textId)}>{getTextLabel(passage.textId)}</span>
                  </div>
                  <span className="font-mono text-[11px] text-fg-faint">{passage.passageKey}</span>
                </div>
                {passage.originalText ? (
                  <p className="mb-1 text-sm leading-relaxed text-fg-muted" dir="auto">
                    {passage.originalText}
                  </p>
                ) : null}
                <p className="text-sm leading-relaxed text-fg">{passage.translation}</p>
                {note ? (
                  <p className="mt-2 border-s-2 border-accent/40 ps-2.5 text-xs text-fg-muted">
                    <span className="font-medium text-fg">Note:</span> {note}
                  </p>
                ) : null}
              </li>
            );
          })}
        </ol>
      )}

      <p className="mt-6 text-center text-xs text-fg-faint">
        Encoded in the link itself · no account, no stored copy · {locale.toUpperCase()}
      </p>
    </Page>
  );
}

export function SharedClient() {
  return (
    <Suspense fallback={null}>
      <SharedInner />
    </Suspense>
  );
}
