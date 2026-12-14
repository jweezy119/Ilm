'use client';

import { useState } from 'react';
import { Activity, AlertTriangle, CheckCircle2, Clock, RefreshCw, ShieldAlert } from 'lucide-react';
import type { ObservabilitySnapshot } from '@ilm/shared';
import {
  countSavantFallbacks,
  evaluateObservabilityAlerts,
  formatLatencyMs,
  formatUptime,
  OBSERVABILITY_THRESHOLDS,
  sortEndpoints,
  summarizeFallbacks,
  type EndpointSortKey,
} from '@/lib/admin-observability';
import { formatCostUsd, formatCount, formatPercent } from '@/lib/format';

interface ObservabilityPanelProps {
  snapshot: ObservabilitySnapshot | null;
  locale: string;
  lastUpdatedAt: Date | null;
  autoRefresh: boolean;
  busy: boolean;
  error: string | null;
  onToggleAutoRefresh: () => void;
  onRefresh: () => void;
}

const SORT_OPTIONS: Array<{ key: EndpointSortKey; label: string }> = [
  { key: 'calls', label: 'Calls' },
  { key: 'p95', label: 'p95' },
  { key: 'errors', label: 'Errors' },
];

export function ObservabilityPanel({
  snapshot,
  locale,
  lastUpdatedAt,
  autoRefresh,
  busy,
  error,
  onToggleAutoRefresh,
  onRefresh,
}: ObservabilityPanelProps) {
  const [sortBy, setSortBy] = useState<EndpointSortKey>('calls');

  if (error && !snapshot) {
    return (
      <p
        role="alert"
        aria-live="assertive"
        className="flex items-start gap-2 rounded-xl border border-status-danger-border bg-status-danger-bg p-4 text-sm text-status-danger-fg"
      >
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
        {error}
      </p>
    );
  }

  if (!snapshot) {
    return (
      <div className="rounded-2xl border border-line bg-panel/40 p-6 text-sm text-fg-muted">
        No observability snapshot loaded yet.
      </div>
    );
  }

  const alerts = evaluateObservabilityAlerts(snapshot);
  const fallbacks = summarizeFallbacks(snapshot.savant.fallbacks);
  const totalFallbacks = countSavantFallbacks(snapshot.savant.fallbacks);
  const sortedEndpoints = sortEndpoints(snapshot.endpoints, sortBy);

  const cacheHitStatus =
    snapshot.savant.totalCalls < OBSERVABILITY_THRESHOLDS.savantMinCallsForRatio
      ? 'neutral'
      : snapshot.savant.overallCacheHitRatio < OBSERVABILITY_THRESHOLDS.cacheHitDangerBelow
        ? 'danger'
        : snapshot.savant.overallCacheHitRatio < OBSERVABILITY_THRESHOLDS.cacheHitWarnBelow
          ? 'warn'
          : 'ok';

  const statusBadgeClass = (level: 'ok' | 'warn' | 'danger' | 'neutral') => {
    if (level === 'ok') return 'border-status-ok-border bg-status-ok-bg text-status-ok-fg';
    if (level === 'warn') return 'border-status-warn-border bg-status-warn-bg text-status-warn-fg';
    if (level === 'danger') return 'border-status-danger-border bg-status-danger-bg text-status-danger-fg';
    return 'border-status-neutral-border bg-status-neutral-bg text-status-neutral-fg';
  };

  return (
    <div className="space-y-6">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-panel/40 px-4 py-3">
        <div
          role="status"
          aria-live="polite"
          className="flex items-center gap-2 text-xs text-fg-muted tabular-nums"
        >
          <Activity className="h-3.5 w-3.5 text-accent" aria-hidden />
          <span>
            {lastUpdatedAt
              ? `Updated ${lastUpdatedAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}`
              : 'Live snapshot'}
          </span>
          <span className="text-fg-faint">·</span>
          <span>Zero-PII in-process counters (resets on deploy)</span>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            aria-pressed={autoRefresh}
            onClick={onToggleAutoRefresh}
            className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors ${
              autoRefresh
                ? 'border-status-ok-border bg-status-ok-bg text-status-ok-fg'
                : 'border-line bg-raised text-fg-muted hover:text-fg'
            }`}
          >
            <Clock className="h-3.5 w-3.5" aria-hidden />
            {autoRefresh ? 'Auto-refresh: 15s' : 'Auto-refresh: off'}
          </button>
          <button
            type="button"
            onClick={onRefresh}
            disabled={busy}
            className="btn btn-secondary h-8 px-2.5 text-xs"
            aria-label="Refresh observability"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${busy ? 'animate-spin' : ''}`} aria-hidden />
            Refresh
          </button>
        </div>
      </div>

      {error ? (
        <p
          role="alert"
          aria-live="assertive"
          className="flex items-start gap-2 rounded-xl border border-status-warn-border bg-status-warn-bg p-3 text-xs text-status-warn-fg"
        >
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
          Last refresh failed: {error}
        </p>
      ) : null}

      {/* KPI Summary Strip */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-line bg-panel/40 p-4">
          <p className="text-xs text-fg-muted">Process uptime</p>
          <p className="mt-1 font-mono text-xl font-semibold text-fg tabular-nums">
            {formatUptime(snapshot.uptimeSeconds)}
          </p>
          <p className="mt-1 text-xs text-fg-faint tabular-nums">
            {formatCount(snapshot.endpoints.length, locale)} active routes tracked
          </p>
        </div>

        <div className="rounded-2xl border border-line bg-panel/40 p-4">
          <p className="text-xs text-fg-muted">Savant calls &amp; est. spend</p>
          <p className="mt-1 font-mono text-xl font-semibold text-fg tabular-nums">
            {formatCount(snapshot.savant.totalCalls, locale)}
          </p>
          <p className="mt-1 text-xs text-fg-faint tabular-nums">
            {formatCostUsd(snapshot.savant.totalCostUsd, locale)} · {formatCount(totalFallbacks, locale)} fallbacks
          </p>
        </div>

        <div className="rounded-2xl border border-line bg-panel/40 p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs text-fg-muted">Savant prefix cache hit</p>
            <span className={`rounded-full border px-2 py-0.5 text-xs font-medium ${statusBadgeClass(cacheHitStatus)}`}>
              {cacheHitStatus === 'neutral' ? 'low n' : cacheHitStatus}
            </span>
          </div>
          <p className="mt-1 font-mono text-xl font-semibold text-fg tabular-nums">
            {snapshot.savant.totalCalls > 0
              ? formatPercent(snapshot.savant.overallCacheHitRatio, locale)
              : '—'}
          </p>
          <p className="mt-1 text-xs text-fg-faint">Target ≥ 70% cached prefix</p>
        </div>

        <div className="rounded-2xl border border-line bg-panel/40 p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs text-fg-muted">429 rate-limit hits</p>
            <span
              className={`rounded-full border px-2 py-0.5 text-xs font-medium ${statusBadgeClass(
                snapshot.rateLimits.totalHits > 0 ? 'warn' : 'ok'
              )}`}
            >
              {snapshot.rateLimits.totalHits > 0 ? 'active' : 'clear'}
            </span>
          </div>
          <p className="mt-1 font-mono text-xl font-semibold text-fg tabular-nums">
            {formatCount(snapshot.rateLimits.totalHits, locale)}
          </p>
          <p className="mt-1 text-xs text-fg-faint tabular-nums">
            {formatCount(snapshot.rateLimits.byRoute.length, locale)} affected routes
          </p>
        </div>
      </div>

      {/* Threshold Alerts Strip */}
      <section className="rounded-2xl border border-line bg-panel/40 p-4">
        <h2 className="mb-3 text-sm font-semibold text-fg">Threshold status</h2>
        {alerts.length === 0 ? (
          <div className="inline-flex items-center gap-2 rounded-xl border border-status-ok-border bg-status-ok-bg px-3 py-2 text-xs font-medium text-status-ok-fg">
            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden />
            All tracked metrics within nominal thresholds.
          </div>
        ) : (
          <ul className="grid gap-2 sm:grid-cols-2">
            {alerts.map((alert) => (
              <li
                key={alert.id}
                className={`flex items-start gap-2 rounded-xl border p-3 text-xs ${statusBadgeClass(alert.severity)}`}
              >
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                <div className="min-w-0">
                  <p className="font-semibold">{alert.label}</p>
                  <p className="mt-0.5 opacity-90 tabular-nums">{alert.detail}</p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Savant by Scope + Fallbacks */}
      <section className="rounded-2xl border border-line bg-panel/40 p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-fg">Savant deep-read by scope</h2>
          {fallbacks.length > 0 ? (
            <div className="flex flex-wrap items-center gap-1.5">
              {fallbacks.map((fb) => (
                <span
                  key={fb.reason}
                  className="rounded-full border border-status-warn-border bg-status-warn-bg px-2 py-0.5 font-mono text-xs text-status-warn-fg tabular-nums"
                >
                  {fb.reason}: {formatCount(fb.count, locale)}
                </span>
              ))}
            </div>
          ) : null}
        </div>

        {snapshot.savant.byScope.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-start text-xs tabular-nums">
              <thead className="text-fg-muted">
                <tr>
                  <th className="pb-2 text-start font-normal">Scope</th>
                  <th className="pb-2 text-end font-normal">Calls</th>
                  <th className="pb-2 text-end font-normal">Savant / Derived</th>
                  <th className="pb-2 text-end font-normal">Cache hit</th>
                  <th className="pb-2 text-end font-normal">Latest hit</th>
                  <th className="pb-2 text-end font-normal">Cost</th>
                  <th className="pb-2 text-end font-normal">p50 / p95</th>
                </tr>
              </thead>
              <tbody>
                {snapshot.savant.byScope.map((scope) => (
                  <tr key={scope.scope} className="border-t border-line-soft">
                    <td className="py-2 font-mono text-fg">{scope.scope}</td>
                    <td className="py-2 text-end font-mono">{formatCount(scope.calls, locale)}</td>
                    <td className="py-2 text-end font-mono text-fg-muted">
                      {formatCount(scope.savantCalls, locale)} / {formatCount(scope.derivedCalls, locale)}
                    </td>
                    <td className="py-2 text-end font-mono">{formatPercent(scope.cacheHitRatio, locale)}</td>
                    <td className="py-2 text-end font-mono text-fg-muted">
                      {formatPercent(scope.lastCacheHitRatio, locale)}
                    </td>
                    <td className="py-2 text-end font-mono">{formatCostUsd(scope.totalCostUsd, locale)}</td>
                    <td className="py-2 text-end font-mono text-fg-muted">
                      {formatLatencyMs(scope.p50Ms)} / {formatLatencyMs(scope.p95Ms)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-sm text-fg-muted">No Savant deep-read calls recorded since boot.</p>
        )}
      </section>

      {/* Rate-Limit Hits by Route */}
      {snapshot.rateLimits.byRoute.length > 0 ? (
        <section className="rounded-2xl border border-line bg-panel/40 p-4">
          <h2 className="mb-3 text-sm font-semibold text-fg">Rate-limit rejections by route</h2>
          <div className="flex flex-wrap gap-2">
            {snapshot.rateLimits.byRoute.map((entry) => (
              <span
                key={entry.route}
                className="inline-flex items-center gap-2 rounded-xl border border-status-warn-border bg-status-warn-bg px-3 py-1.5 font-mono text-xs text-status-warn-fg tabular-nums"
              >
                <span>{entry.route}</span>
                <span className="font-semibold">{formatCount(entry.hits, locale)}</span>
              </span>
            ))}
          </div>
        </section>
      ) : null}

      {/* HTTP Endpoints Table */}
      <section className="rounded-2xl border border-line bg-panel/40 p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-fg">
            HTTP endpoints ({formatCount(snapshot.endpoints.length, locale)})
          </h2>
          <div className="inline-flex items-center gap-1 rounded-lg border border-line bg-raised p-0.5">
            {SORT_OPTIONS.map((opt) => (
              <button
                key={opt.key}
                type="button"
                aria-pressed={sortBy === opt.key}
                onClick={() => setSortBy(opt.key)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                  sortBy === opt.key
                    ? 'bg-accent text-accent-fg'
                    : 'text-fg-muted hover:text-fg'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {sortedEndpoints.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-start text-xs tabular-nums">
              <thead className="text-fg-muted">
                <tr>
                  <th className="pb-2 text-start font-normal">Route</th>
                  <th className="pb-2 text-end font-normal">Calls</th>
                  <th className="pb-2 text-end font-normal">Errors</th>
                  <th className="pb-2 text-end font-normal">Error rate</th>
                  <th className="pb-2 text-end font-normal">p50</th>
                  <th className="pb-2 text-end font-normal">p95</th>
                </tr>
              </thead>
              <tbody>
                {sortedEndpoints.map((ep) => {
                  const errDanger =
                    ep.calls >= OBSERVABILITY_THRESHOLDS.endpointMinCalls &&
                    ep.errorRate >= OBSERVABILITY_THRESHOLDS.errorRateDangerAt;
                  const errWarn =
                    !errDanger &&
                    ep.calls >= OBSERVABILITY_THRESHOLDS.endpointMinCalls &&
                    ep.errorRate >= OBSERVABILITY_THRESHOLDS.errorRateWarnAt;
                  const p95Danger =
                    ep.calls >= OBSERVABILITY_THRESHOLDS.endpointMinCalls &&
                    ep.p95Ms >= OBSERVABILITY_THRESHOLDS.p95DangerMs;
                  const p95Warn =
                    !p95Danger &&
                    ep.calls >= OBSERVABILITY_THRESHOLDS.endpointMinCalls &&
                    ep.p95Ms >= OBSERVABILITY_THRESHOLDS.p95WarnMs;

                  return (
                    <tr key={ep.route} className="border-t border-line-soft">
                      <td className="py-2 font-mono text-fg">{ep.route}</td>
                      <td className="py-2 text-end font-mono">{formatCount(ep.calls, locale)}</td>
                      <td className="py-2 text-end font-mono text-fg-muted">
                        {formatCount(ep.errors, locale)}
                      </td>
                      <td
                        className={`py-2 text-end font-mono ${
                          errDanger
                            ? 'font-semibold text-status-danger-fg'
                            : errWarn
                              ? 'font-semibold text-status-warn-fg'
                              : 'text-fg-muted'
                        }`}
                      >
                        {formatPercent(ep.errorRate, locale)}
                      </td>
                      <td className="py-2 text-end font-mono text-fg-muted">{formatLatencyMs(ep.p50Ms)}</td>
                      <td
                        className={`py-2 text-end font-mono ${
                          p95Danger
                            ? 'font-semibold text-status-danger-fg'
                            : p95Warn
                              ? 'font-semibold text-status-warn-fg'
                              : 'text-fg'
                        }`}
                      >
                        {formatLatencyMs(ep.p95Ms)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-sm text-fg-muted">No HTTP requests recorded yet.</p>
        )}
      </section>

      <p className="text-xs text-fg-faint">
        Prometheus text exposition is live at <code className="font-mono">/metrics</code> on <code className="font-mono">ilm-api</code> for Fly.io Grafana scraping.
      </p>
    </div>
  );
}
