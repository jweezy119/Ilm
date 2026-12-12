'use client';

import { useEffect, useState } from 'react';
import { Link } from '@/i18n/navigation';
import { Users, ArrowRight, ArrowLeftRight } from 'lucide-react';
import type { FigureSummary } from '@ilm/shared';
import { api } from '@/lib/api';
import { Page, PageHeader, Empty } from '@/components/Shell';
import { getTextChipClass } from '@/lib/utils';
import { SupportBanner } from '@/components/SupportBanner';

export function FiguresClient() {
  const [figures, setFigures] = useState<FigureSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    api
      .figures()
      .then((data) => {
        if (!cancelled) setFigures(data.figures);
      })
      .catch((caught) => {
        if (!cancelled) setError(caught instanceof Error ? caught.message : 'Could not load figures.');
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <Page wide>
      <PageHeader
        title="Figures across traditions"
        description="People named across multiple sacred corpora, with their surface forms in each script, explicit textual basis, and per-corpus mention counts."
        action={
          <Link href="/figures/compare" className="btn btn-secondary text-xs">
            <ArrowLeftRight className="h-3.5 w-3.5" aria-hidden />
            Compare two figures
          </Link>
        }
      />

      {error ? <Empty icon={Users} title="Could not load figures">{error}</Empty> : null}

      {!figures && !error ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="skeleton h-36 rounded-2xl" />
          ))}
        </div>
      ) : null}

      {figures && figures.length === 0 ? (
        <Empty icon={Users} title="No figures recorded yet">
          Run <code className="font-mono text-xs">npx tsx apps/api/scripts/record-figures.ts</code> to index shared figures across the corpus.
        </Empty>
      ) : null}

      {figures && figures.length > 0 ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {figures.map((fig) => (
            <Link
              key={fig.slug}
              href={`/figure/${encodeURIComponent(fig.slug)}`}
              className="group flex flex-col justify-between rounded-2xl border border-line bg-bg p-5 transition-colors hover:border-accent/50 hover:bg-panel/40"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-lg font-semibold text-fg group-hover:text-accent">
                    {fig.name}
                  </h2>
                  <ArrowRight className="h-4 w-4 text-fg-faint transition-transform group-hover:translate-x-0.5 group-hover:text-accent" aria-hidden />
                </div>

                {fig.forms.length > 0 ? (
                  <p className="mt-1.5 text-sm text-fg-muted" dir="auto">
                    {fig.forms.slice(0, 5).join(' · ')}
                  </p>
                ) : null}
              </div>

              <div className="mt-4 flex flex-wrap gap-1.5">
                {fig.corpora.map((c) => (
                  <span key={c.textId} className={getTextChipClass(c.textId)}>
                    {c.name} · {c.mentions.toLocaleString()}
                  </span>
                ))}
              </div>
            </Link>
          ))}
        </div>
      ) : null}
      <SupportBanner />
    </Page>
  );
}
