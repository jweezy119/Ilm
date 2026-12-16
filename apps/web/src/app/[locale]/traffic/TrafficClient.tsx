'use client';

import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { Activity, AlertTriangle, Bot, Loader2, Server } from 'lucide-react';
import { api, ApiError, type TrafficStats } from '@/lib/api';
import { Page, PageHeader } from '@/components/Shell';
import { cn } from '@/lib/utils';

const RANGES = [7, 14, 30] as const;

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-2xl border border-line bg-panel/40 p-4">
      <p className="text-[11px] font-medium uppercase tracking-wider text-fg-faint">{label}</p>
      <p className="mt-1 font-mono text-2xl tabular-nums text-fg">{value}</p>
      {hint ? <p className="mt-0.5 text-xs text-fg-muted">{hint}</p> : null}
    </div>
  );
}

function Breakdown({
  title,
  icon,
  rows,
  empty,
}: {
  title: string;
  icon: ReactNode;
  rows: Array<{ name: string; calls: number; errors: number; avgMs: number }>;
  empty: string;
}) {
  const max = Math.max(1, ...rows.map((row) => row.calls));
  return (
    <section className="rounded-2xl border border-line bg-panel/40 p-4">
      <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold text-fg">
        {icon}
        {title}
      </h2>
      {rows.length === 0 ? (
        <p className="text-sm text-fg-muted">{empty}</p>
      ) : (
        <ol className="space-y-2.5">
          {rows.map((row) => (
            <li key={row.name} className="space-y-1">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="truncate font-mono text-fg">{row.name}</span>
                <span className="flex shrink-0 items-center gap-2 font-mono text-[11px] text-fg-faint">
                  {row.errors > 0 ? <span className="text-red-600 dark:text-red-400">{row.errors} err</span> : null}
                  <span>{row.avgMs} ms</span>
                  <span className="text-fg">{row.calls.toLocaleString()}</span>
                </span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-line-soft" aria-hidden>
                <div className="h-full rounded-full bg-accent" style={{ width: `${Math.round((row.calls / max) * 100)}%` }} />
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

export function TrafficClient() {
  const t = useTranslations('traffic');
  const [days, setDays] = useState<number>(14);
  const [stats, setStats] = useState<TrafficStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (range: number) => {
    setLoading(true);
    setError(null);
    try {
      setStats(await api.traffic(range));
    } catch (caught) {
      setStats(null);
      setError(caught instanceof ApiError ? caught.message : t('failed'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void load(days);
  }, [days, load]);

  const maxDay = Math.max(1, ...(stats?.byDay.map((day) => day.calls) ?? [0]));

  return (
    <Page wide>
      <PageHeader
        title={t('title')}
        description={t('intro')}
        action={
          <div className="inline-flex rounded-full border border-line bg-bg p-0.5 text-xs">
            {RANGES.map((range) => (
              <button
                key={range}
                type="button"
                onClick={() => setDays(range)}
                aria-pressed={days === range}
                className={cn(
                  'rounded-full px-3 py-1 font-medium transition-colors',
                  days === range ? 'bg-accent text-accent-fg' : 'text-fg-muted hover:text-fg'
                )}
              >
                {range}d
              </button>
            ))}
          </div>
        }
      />

      {error ? (
        <p className="mb-6 flex items-start gap-2 rounded-xl border border-red-300 bg-red-50 p-4 text-sm text-red-800 dark:border-red-800 dark:bg-red-950/50 dark:text-red-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          {error}
        </p>
      ) : null}

      {loading && !stats ? (
        <div className="flex items-center gap-2 py-8 text-sm text-fg-muted" aria-live="polite" aria-busy="true">
          <Loader2 className="h-4 w-4 animate-spin text-accent" aria-hidden />
          {t('counting')}
        </div>
      ) : null}

      {stats ? (
        <div className={cn('space-y-5', loading && 'opacity-60')}>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
            <Stat label={t('requests')} value={stats.totals.calls.toLocaleString()} hint={t('hintDays', { days: stats.days })} />
            <Stat label={t('mcpCalls')} value={stats.totals.mcpCalls.toLocaleString()} hint={t('hintAgentTools')} />
            <Stat label={t('apiCalls')} value={stats.totals.apiCalls.toLocaleString()} hint={t('hintHttpRoutes')} />
            <Stat label={t('errors')} value={stats.totals.errors.toLocaleString()} hint={t('hintErrors')} />
            <Stat label={t('avgLatency')} value={`${stats.totals.avgMs} ms`} hint={t('hintAll')} />
          </div>

          <section className="rounded-2xl border border-line bg-panel/40 p-4">
            <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold text-fg">
              <Activity className="h-4 w-4 text-accent" aria-hidden />
              {t('perDay')}
            </h2>
            <div className="space-y-1.5">
              {stats.byDay.map((day) => {
                const width = Math.round((day.calls / maxDay) * 100);
                const mcpShare = day.calls > 0 ? day.mcpCalls / day.calls : 0;
                return (
                  <div key={day.day} className="flex items-center gap-2 text-[11px]">
                    <span className="w-12 shrink-0 font-mono text-fg-faint">{day.day.slice(5)}</span>
                    <div className="h-4 flex-1 overflow-hidden rounded bg-line-soft" aria-hidden>
                      <div className="flex h-full items-stretch" style={{ width: `${width}%` }}>
                        <div className="bg-accent" style={{ width: `${mcpShare * 100}%` }} title={`${day.mcpCalls} MCP`} />
                        <div className="flex-1 bg-fg-muted/40" title={`${day.apiCalls} API`} />
                      </div>
                    </div>
                    <span className="w-14 shrink-0 text-end font-mono tabular-nums text-fg-muted">
                      {day.calls.toLocaleString()}
                    </span>
                  </div>
                );
              })}
            </div>
            <div className="mt-3 flex items-center gap-4 text-[11px] text-fg-faint">
              <span className="flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-sm bg-accent" aria-hidden /> {t('mcp')}
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-sm bg-fg-muted/40" aria-hidden /> {t('api')}
              </span>
            </div>
          </section>

          <div className="grid gap-4 lg:grid-cols-2">
            <Breakdown
              title={t('mcpTools')}
              icon={<Bot className="h-4 w-4 text-accent" aria-hidden />}
              rows={stats.mcp}
              empty={t('emptyMcp')}
            />
            <Breakdown
              title={t('apiRoutes')}
              icon={<Server className="h-4 w-4 text-accent" aria-hidden />}
              rows={stats.api}
              empty={t('emptyApi')}
            />
          </div>
        </div>
      ) : null}
    </Page>
  );
}
