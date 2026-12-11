'use client';

/**
 * Dimension-matched loading skeletons (see DESIGN.md).
 *
 * Mirrors the exact vertical structure of Savant deep-read and Citation Auditor
 * results to prevent CLS. Uses `.skeleton-shimmer` which collapses to static
 * flat fills under `prefers-reduced-motion: reduce`, and sets `aria-busy="true"`
 * on the container.
 */

export function SavantResultSkeleton({ label }: { label: string }) {
  return (
    <section className="space-y-4" aria-busy="true" aria-label={label}>
      <span className="sr-only">{label}</span>

      {/* Compact telemetry strip mirror */}
      <div className="rounded-2xl border border-line bg-raised p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="skeleton-shimmer h-6 w-36 rounded-full" />
            <div className="skeleton-shimmer h-5 w-48 rounded-md" />
          </div>
          <div className="flex items-center gap-2">
            <div className="skeleton-shimmer h-8 w-24 rounded-lg" />
            <div className="skeleton-shimmer h-8 w-24 rounded-lg" />
          </div>
        </div>
      </div>

      {/* Distribution strip mirror */}
      <div className="rounded-xl border border-line bg-panel p-4">
        <div className="skeleton-shimmer mb-3 h-3 w-40 rounded" />
        <div className="grid gap-2.5 sm:grid-cols-2">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="flex items-center gap-3">
              <div className="skeleton-shimmer h-3.5 w-28 rounded" />
              <div className="skeleton-shimmer h-2 flex-1 rounded-full" />
              <div className="skeleton-shimmer h-3.5 w-6 rounded" />
            </div>
          ))}
        </div>
      </div>

      {/* 3 finding card mirrors */}
      <div className="space-y-3">
        {[0, 1, 2].map((i) => (
          <div key={i} className="rounded-xl border border-line bg-panel p-4">
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <div className="skeleton-shimmer h-5 w-20 rounded-full" />
              <div className="skeleton-shimmer h-5 w-16 rounded-full" />
              <div className="skeleton-shimmer h-4 w-32 rounded" />
              <div className="skeleton-shimmer ms-auto h-4 w-20 rounded" />
            </div>
            <div className="space-y-2">
              <div className="skeleton-shimmer h-4 w-full rounded" />
              <div className="skeleton-shimmer h-4 w-5/6 rounded" />
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

export function SearchResultSkeleton({ label }: { label: string }) {
  return (
    <section className="mt-6 space-y-4" aria-busy="true" aria-label={label}>
      <span className="sr-only">{label}</span>

      {/* Result count & metadata bar mirror */}
      <div className="flex flex-wrap items-center gap-3 border-b border-line pb-3">
        <div className="skeleton-shimmer h-4 w-24 rounded" />
        <div className="skeleton-shimmer h-3.5 w-32 rounded" />
        <div className="skeleton-shimmer h-3.5 w-12 rounded" />
        <div className="skeleton-shimmer ms-auto h-3.5 w-20 rounded" />
      </div>

      {/* 5 PassageCard mirrors (matches exact vertical rhythm to prevent CLS) */}
      <div className="divide-y divide-line">
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className="py-5">
            <div className="mb-2 flex items-center gap-2 ps-9">
              <div className="skeleton-shimmer h-5 w-16 rounded-full" />
              <div className="skeleton-shimmer h-4 w-32 rounded" />
              <div className="skeleton-shimmer ms-auto h-4 w-10 rounded" />
            </div>
            <div className="space-y-2 ps-9">
              <div className="skeleton-shimmer h-4 w-full rounded" />
              <div className="skeleton-shimmer h-4 w-5/6 rounded" />
              <div className="skeleton-shimmer h-3.5 w-2/3 rounded" />
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

export function AuditResultSkeleton({ label }: { label: string }) {
  return (
    <section className="space-y-4" aria-busy="true" aria-label={label}>
      <span className="sr-only">{label}</span>

      {/* Summary strip mirror */}
      <div className="rounded-xl border border-line bg-raised p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="skeleton-shimmer h-5 w-28 rounded" />
            <div className="skeleton-shimmer h-5 w-16 rounded-full" />
            <div className="skeleton-shimmer h-5 w-20 rounded-full" />
            <div className="skeleton-shimmer h-5 w-20 rounded-full" />
          </div>
          <div className="skeleton-shimmer h-8 w-36 rounded-lg" />
        </div>
      </div>

      {/* 3 audit card mirrors */}
      <div className="space-y-3">
        {[0, 1, 2].map((i) => (
          <div key={i} className="rounded-xl border border-line bg-panel p-4">
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <div className="skeleton-shimmer h-5 w-24 rounded-full" />
              <div className="skeleton-shimmer h-5 w-16 rounded-full" />
              <div className="skeleton-shimmer h-4 w-24 rounded" />
              <div className="skeleton-shimmer ms-auto h-4 w-24 rounded" />
            </div>
            <div className="mb-3 rounded-lg border border-line bg-raised p-3">
              <div className="skeleton-shimmer mb-2 h-3 w-32 rounded" />
              <div className="skeleton-shimmer h-4 w-4/5 rounded" />
            </div>
            <div className="space-y-2">
              <div className="skeleton-shimmer h-4 w-full rounded" />
              <div className="skeleton-shimmer h-4 w-3/4 rounded" />
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
