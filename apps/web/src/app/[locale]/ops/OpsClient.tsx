'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ChevronRight,
  Cloud,
  ExternalLink,
  KeyRound,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import type { OpsEvent, OpsSnapshot, SpendTone } from '@/lib/ops';
import {
  formatNumber,
  formatTime,
  formatUsd,
  corpusLabel,
  healthManifest,
  healthStatus,
  layaStatusLabel,
  manifestInfo,
  manifestLabel,
  memoryLimitLabel,
  spendTone,
} from '@/lib/ops';

type View = 'loading' | 'login' | 'ready' | 'error';

const AUTO_REFRESH_MS = 30_000;

function StatusPill({ children, tone }: { children: React.ReactNode; tone: 'good' | 'warn' | 'bad' | 'muted' }) {
  const className =
    tone === 'good'
      ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300'
      : tone === 'warn'
        ? 'border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300'
        : tone === 'bad'
          ? 'border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-300'
          : 'border-line bg-panel/40 text-fg-muted';
  return (
    <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium ${className}`}>
      {children}
    </span>
  );
}

function Card({ title, children, aside }: { title: string; children: React.ReactNode; aside?: React.ReactNode }) {
  return (
    <section className="rounded-2xl border border-line bg-panel/40 p-4 sm:p-5">
      <header className="mb-3 flex items-start justify-between gap-3">
        <h2 className="text-sm font-semibold text-fg">{title}</h2>
        {aside}
      </header>
      <div className="space-y-3">{children}</div>
    </section>
  );
}

function SpendBar({
  percent,
  tone,
  label,
  ariaLabel,
}: {
  percent: number;
  tone: SpendTone;
  label: string;
  ariaLabel: string;
}) {
  const width = Math.max(0, Math.min(100, percent));
  const color =
    tone === 'red'
      ? 'rgb(239 68 68)'
      : tone === 'amber'
        ? 'rgb(245 158 11)'
        : tone === 'green'
          ? 'rgb(16 185 129)'
          : 'rgb(100 110 120)';
  return (
    <div>
      <div className="mb-1 flex items-end justify-between gap-3 text-xs text-fg-muted">
        <span>{label}</span>
        <span className="font-mono tabular-nums text-fg">{Math.round(width)}%</span>
      </div>
      <svg
        viewBox="0 0 100 10"
        preserveAspectRatio="none"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(width)}
        aria-label={ariaLabel}
        className="h-3 w-full overflow-hidden rounded-full bg-line-soft"
      >
        <rect x={0} y={0} width={100} height={10} rx={5} fill="rgb(226 232 240 / 0.5)" />
        <rect x={0} y={0} width={width} height={10} rx={5} fill={color} />
      </svg>
    </div>
  );
}

function EventList({ events }: { events: OpsEvent[] }) {
  if (events.length === 0) {
    return <p className="text-sm text-fg-muted">No provider, budget, or saturation events recorded yet.</p>;
  }
  return (
    <ul className="divide-y divide-line-soft text-xs">
      {events.slice(0, 20).map((event, index) => {
        const title =
          event.provider === 'jev'
            ? event.kind === 'provider_error'
              ? 'Provider error'
              : event.kind === 'budget_exhausted'
                ? 'Budget exhausted'
                : 'Semaphore busy'
            : event.kind === 'success'
              ? 'Savant deep read'
              : event.kind === 'derived'
                ? 'Savant derived fallback'
                : event.kind === 'budget'
                  ? event.detail?.includes('quota write failed')
                    ? 'Savant quota write failure'
                    : 'Savant budget refusal'
                  : event.kind === 'rate_limit'
                    ? 'Savant rate-limit refusal'
                    : 'Savant error';
        return (
          <li
            key={`${event.provider}-${event.at}-${event.kind}-${index}`}
            className="flex items-start justify-between gap-3 py-1.5"
          >
            <span className="flex items-start gap-2">
              <span
                className={`mt-1 h-1.5 w-1.5 shrink-0 rounded-full ${
                  event.kind === 'provider_error' || event.kind === 'error'
                    ? 'bg-red-500'
                    : event.kind === 'budget_exhausted' || event.kind === 'budget' || event.kind === 'rate_limit'
                      ? 'bg-amber-500'
                      : 'bg-amber-500'
                }`}
                aria-hidden
              />
              <span>
                <span className="font-medium text-fg">
                  {event.provider === 'savant' ? 'Savant: ' : ''}
                  {title}
                </span>
                <span className="text-fg-muted">
                  {' — '}
                  {event.detail ?? (event.provider === 'jev' ? 'route not captured in this event log' : 'no detail')}
                </span>
              </span>
            </span>
            <time className="shrink-0 font-mono text-fg-faint" dateTime={event.at}>
              {formatTime(event.at)}
            </time>
          </li>
        );
      })}
    </ul>
  );
}

function formatTop(items: Array<Record<string, number>>): string {
  if (!items.length) return '—';
  return items
    .map((item) => {
      const entry = Object.entries(item)[0];
      return entry ? `${entry[0]} (${formatNumber(entry[1])})` : '—';
    })
    .join(' · ');
}

function FeatureCostTable({ rows }: { rows: OpsSnapshot['costByFeature'] }) {
  if (!rows.length) return <p className="text-sm text-fg-muted">No feature cost rows yet.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[40rem] text-xs">
        <thead className="text-fg-muted">
          <tr>
            <th className="pb-1 text-start font-normal">Feature</th>
            <th className="pb-1 text-end font-normal">Calls 7d</th>
            <th className="pb-1 text-end font-normal">Cost today</th>
            <th className="pb-1 text-end font-normal">Cost 7d</th>
            <th className="pb-1 text-end font-normal">% cap</th>
            <th className="pb-1 text-end font-normal">Derived share</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.feature} className="border-t border-line-soft">
              <td className="py-1 font-mono text-fg-muted">{row.feature}</td>
              <td className="py-1 text-end font-mono tabular-nums">{formatNumber(row.calls7d)}</td>
              <td className="py-1 text-end font-mono tabular-nums">{formatUsd(row.costTodayUsd)}</td>
              <td className="py-1 text-end font-mono tabular-nums">{formatUsd(row.cost7dUsd)}</td>
              <td className="py-1 text-end font-mono tabular-nums">{Math.round(row.jevPctOfCap)}%</td>
              <td className="py-1 text-end font-mono tabular-nums">{Math.round(row.derivedShare)}%</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function FeatureUsageTable({ rows }: { rows: OpsSnapshot['usageByFeature'] }) {
  if (!rows.length) return <p className="text-sm text-fg-muted">No reader usage rows yet.</p>;
  return (
    <div className="space-y-2">
      {rows.map((row) => (
        <div key={row.feature} className="rounded-xl border border-line bg-bg/30 p-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-mono text-fg">{row.feature}</span>
            <span className="text-fg-muted">
              {formatNumber(row.countsToday)} today · {formatNumber(row.counts7d)} 7d
            </span>
          </div>
          <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-[11px] text-fg-muted sm:grid-cols-4">
            <div>
              <dt>Top texts</dt>
              <dd className="text-fg">{formatTop(row.topTexts)}</dd>
            </div>
            <div>
              <dt>Top traditions</dt>
              <dd className="text-fg">{formatTop(row.topTraditions)}</dd>
            </div>
            <div>
              <dt>Top scopes</dt>
              <dd className="text-fg">{formatTop(row.topScopes)}</dd>
            </div>
            <div>
              <dt>Literal / semantic</dt>
              <dd className="text-fg">
                {Object.entries(row.literalVsSemantic)
                  .map(([key, value]) => `${key} ${formatNumber(value)}`)
                  .join(' · ') || '—'}
              </dd>
            </div>
            <div>
              <dt>Jev / derived</dt>
              <dd className="text-fg">
                {formatNumber(row.jevVsDerived.jev)} / {formatNumber(row.jevVsDerived.derived)}
              </dd>
            </div>
            <div>
              <dt>Derived share</dt>
              <dd className="text-fg">{Math.round(row.derivedShare)}%</dd>
            </div>
            <div>
              <dt>Savant reads / cost</dt>
              <dd className="text-fg">
                {formatNumber(row.savantReads)} · {formatUsd(row.savantCostUsd)}
              </dd>
            </div>
            <div>
              <dt>Laya calls / cost</dt>
              <dd className="text-fg">
                {formatNumber(row.layaCalls)} · {formatUsd(row.layaCostUsd)}
              </dd>
            </div>
            <div>
              <dt>Prefix cache hit</dt>
              <dd className="text-fg">{Math.round(row.cacheHitPct)}%</dd>
            </div>
            <div>
              <dt>Tokens</dt>
              <dd className="text-fg">{formatNumber(row.tokens)}</dd>
            </div>
          </dl>
        </div>
      ))}
    </div>
  );
}

function EfficiencyPanel({
  efficiency,
  savant,
}: {
  efficiency: OpsSnapshot['efficiency'];
  savant: OpsSnapshot['savant'];
}) {
  if (!efficiency) return <p className="text-sm text-fg-muted">Efficiency data unavailable.</p>;
  const zeroCacheWarning =
    savant?.today?.prefixCacheWarning ??
    (savant?.today != null &&
      savant.today.calls > 0 &&
      (savant.today.inputTokens ?? 0) > 0 &&
      (savant.today.cachedInputTokens ?? 0) === 0);
  return (
    <>
      <dl className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
        <HealthStat
          label="Jev spend / cap"
          value={`${formatUsd(efficiency.jevSpendUsd)} / ${formatUsd(efficiency.jevCapUsd)}`}
        />
        <HealthStat label="Jev % cap" value={`${Math.round(efficiency.jevPctOfCap)}%`} />
        <HealthStat
          label="Savant spend / cap"
          value={`${formatUsd(efficiency.savantSpendUsd)} / ${formatUsd(efficiency.savantCapUsd)}`}
        />
        <HealthStat label="Savant % cap" value={`${Math.round(efficiency.savantPctOfCap)}%`} />
        <HealthStat label="Combined spend" value={formatUsd(efficiency.combinedSpendUsd)} />
        <HealthStat label="Savant prefix cache" value={`${Math.round(efficiency.savantPrefixCacheHitPct)}%`} />
        <HealthStat label="Savant cost / read" value={formatUsd(efficiency.savantCostPerReadUsd)} />
        <HealthStat label="Savant avg latency" value={`${Math.round(efficiency.savantAvgLatencyMs)} ms`} />
        <HealthStat label="Jev derived share" value={`${Math.round(efficiency.jevDerivedShare)}%`} />
        <HealthStat
          label="Busy 429 routes"
          value={
            efficiency.busy429ByRoute.length
              ? efficiency.busy429ByRoute
                  .slice(0, 3)
                  .map((hit) => `${hit.route} (${formatNumber(hit.hits)})`)
                  .join(' · ')
              : '—'
          }
        />
        <HealthStat label="Projected daily" value={formatUsd(efficiency.projectedDailySpendUsd)} />
        <HealthStat
          label="API RSS / heap"
          value={`${efficiency.apiRssMb} MB / ${efficiency.apiHeapUsedMb} MB`}
        />
        <HealthStat
          label="Memory limit"
          value={efficiency.memoryLimitMb != null ? `${efficiency.memoryLimitMb} MB` : 'optional (Fly)'}
        />
      </dl>
      {zeroCacheWarning ? (
        <p className="mt-2 rounded-lg border border-amber-400/40 bg-amber-400/10 px-3 py-2 text-[11px] text-fg">
          Savant prefix cache hit is 0% on today’s calls. Check cachedInputTokens/inputTokens and whether Savant requests
          carry a stable prefix before treating savings as expected.
        </p>
      ) : null}
      <p className="mt-2 text-[11px] text-fg-faint">
        Savant prefix cache hit uses cachedInputTokens / inputTokens. Cached calls are also counted separately in the Savant
        row above.
      </p>
      <p className="text-[11px] text-fg-faint">
        Caps are separate: Jev and Savant never share a budget. Projected daily spend is the current Jev plus Savant
        spend; it is not a forecast.
      </p>
    </>
  );
}

function JudgeRoutingPanel({
  routing,
  telemetry,
}: {
  routing: OpsSnapshot['judgeRouting'];
  telemetry: OpsSnapshot['judgeTelemetry'];
}) {
  if (!routing) return <p className="text-sm text-fg-muted">Judge routing data unavailable.</p>;

  const rows = routing.byFeature.filter((row) => row.calls > 0 || row.escalations > 0);
  let jevCallsAvoided = 0;
  for (const entry of telemetry ?? []) {
    const value = entry.telemetry;
    if (value && typeof value === 'object' && !Array.isArray(value) && typeof (value as { jevCallsAvoided?: unknown }).jevCallsAvoided === 'number') {
      jevCallsAvoided += Number((value as { jevCallsAvoided: number }).jevCallsAvoided) || 0;
    }
  }

  return (
    <>
      <dl className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
        <HealthStat label="Jev calls" value={formatNumber(routing.totals.jev)} />
        <HealthStat label="Laya calls" value={formatNumber(routing.totals.laya)} />
        <HealthStat label="Derived fallbacks" value={formatNumber(routing.totals.derived)} />
        <HealthStat label="Busy / budget / provider" value={`${formatNumber(routing.totals.busy)} / ${formatNumber(routing.totals.budget)} / ${formatNumber(routing.totals.provider_error)}`} />
        <HealthStat label="Escalation rate" value={`${routing.totals.escalationRate}%`} />
        <HealthStat
          label="Escalations (low / high-rigor)"
          value={`${formatNumber(routing.totals.escalations)} (${formatNumber(routing.totals.escalationsLowConfidence)} / ${formatNumber(routing.totals.escalationsHighRigor)})`}
        />
        <HealthStat
          label="Questions escalated / saved"
          value={`${formatNumber(routing.totals.questionsEscalated)} / ${formatNumber(routing.totals.questionsSaved)}`}
        />
        <HealthStat label="Jev calls avoided (Laya-first)" value={formatNumber(jevCallsAvoided)} />
      </dl>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full min-w-[44rem] text-xs">
          <thead className="text-fg-muted">
            <tr>
              <th className="pb-1 text-start font-normal">Route</th>
              <th className="pb-1 text-end font-normal">Jev</th>
              <th className="pb-1 text-end font-normal">Laya</th>
              <th className="pb-1 text-end font-normal">Derived</th>
              <th className="pb-1 text-end font-normal">Escal.</th>
              <th className="pb-1 text-end font-normal">Q saved</th>
              <th className="pb-1 text-end font-normal">Candidates</th>
              <th className="pb-1 text-end font-normal">Questions</th>
              <th className="pb-1 text-end font-normal">Pruned</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.feature} className="border-t border-border/60">
                <td className="py-1">{row.feature}</td>
                <td className="py-1 text-end">{formatNumber(row.jev)}</td>
                <td className="py-1 text-end">{formatNumber(row.laya)}</td>
                <td className="py-1 text-end">{formatNumber(row.derived)}</td>
                <td className="py-1 text-end">{formatNumber(row.escalations)}</td>
                <td className="py-1 text-end">{formatNumber(row.questionsSaved)}</td>
                <td className="py-1 text-end">{row.candidateCount != null ? formatNumber(row.candidateCount) : '—'}</td>
                <td className="py-1 text-end">{row.questionCount != null ? formatNumber(row.questionCount) : '—'}</td>
                <td className="py-1 text-end">{row.prunedQuestions != null ? formatNumber(row.prunedQuestions) : '—'}</td>
              </tr>
            ))}
            {rows.length === 0 ? (
              <tr>
                <td className="py-1 text-fg-muted" colSpan={9}>
                  No judge calls recorded in this process yet.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-[11px] text-fg-faint">
        Per-process counters since the API started; they reset on deploy. Laya-first escalation fires only when Laya
        confidence is below the configured threshold or the request sets high-rigor mode. Jev busy remains a 429, not a
        silent Laya fallback.
      </p>
    </>
  );
}

export function OpsClient() {
  const [view, setView] = useState<View>('loading');
  const [snapshot, setSnapshot] = useState<OpsSnapshot | null>(null);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [autoRefresh, setAutoRefresh] = useState(false);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const requestRef = useRef(0);

  const load = useCallback(async () => {
    const requestId = ++requestRef.current;
    setBusy(true);
    setError(null);
    try {
      const response = await fetch('/api/ops/overview', { cache: 'no-store' });
      if (response.status === 401) {
        if (requestId === requestRef.current) setView('login');
        return;
      }
      if (!response.ok) {
        if (requestId === requestRef.current) {
          setError('Ops data is not available. Check that the admin token and API connection are configured.');
          setView('error');
        }
        return;
      }
      const data = (await response.json()) as OpsSnapshot;
      if (requestId !== requestRef.current) return;
      setSnapshot(data);
      setUpdatedAt(new Date());
      setView('ready');
    } catch {
      if (requestId === requestRef.current) {
        setError('Could not reach the ops data source.');
        setView('error');
      }
    } finally {
      if (requestId === requestRef.current) setBusy(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!autoRefresh || view !== 'ready') return;
    const id = window.setInterval(() => {
      if (document.hidden) return;
      void load();
    }, AUTO_REFRESH_MS);
    return () => window.clearInterval(id);
  }, [autoRefresh, view, load]);

  const login = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const response = await fetch('/api/admin/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ token: password }),
      });
      if (!response.ok) throw new Error('Invalid admin token.');
      setPassword('');
      await load();
    } catch {
      setError('That token was not accepted.');
      setView('login');
    } finally {
      setBusy(false);
    }
  };

  const lock = async () => {
    try {
      await fetch('/api/admin/logout', { method: 'POST' });
    } finally {
      setSnapshot(null);
      setUpdatedAt(null);
      setView('login');
      setError(null);
    }
  };

  if (view === 'loading') {
    return (
      <div className="mx-auto flex max-w-5xl items-center gap-2 px-4 py-16 text-sm text-fg-muted">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
        Loading operations…
      </div>
    );
  }

  if (view === 'login') {
    return (
      <div className="mx-auto w-full max-w-md px-4 py-16">
        <div className="rounded-2xl border border-line bg-panel/40 p-5">
          <div className="mb-4 flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-fg-muted" aria-hidden />
            <h1 className="text-lg font-semibold text-fg">Operations</h1>
          </div>
          <p className="mb-4 text-sm text-fg-muted">
            Sign in with the admin token. The browser keeps an HttpOnly session cookie; the token itself is not stored
            there.
          </p>
          <form onSubmit={(event) => void login(event)}>
            <label className="text-xs font-medium text-fg-muted" htmlFor="ops-token">
              Admin token
            </label>
            <input
              id="ops-token"
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="Admin token"
              autoComplete="current-password"
              className="mt-2 h-9 w-full rounded-lg border border-line bg-bg px-2.5 text-sm text-fg outline-none focus:border-accent"
            />
            <button type="submit" disabled={busy || !password.trim()} className="btn btn-primary mt-3 h-9 w-full">
              {busy ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
              ) : (
                <ShieldCheck className="h-4 w-4" aria-hidden />
              )}
              Unlock
            </button>
          </form>
          {error ? (
            <p role="alert" className="mt-3 text-sm text-red-600 dark:text-red-400">
              {error}
            </p>
          ) : null}
        </div>
      </div>
    );
  }

  if (view === 'error') {
    return (
      <div className="mx-auto w-full max-w-2xl px-4 py-16">
        <div className="rounded-2xl border border-red-500/30 bg-red-500/10 p-5">
          <div className="mb-2 flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 text-red-600 dark:text-red-400" aria-hidden />
            <h1 className="text-lg font-semibold text-fg">Ops data unavailable</h1>
          </div>
          <p className="text-sm text-fg-muted">{error}</p>
          <button type="button" onClick={() => void load()} disabled={busy} className="btn btn-secondary mt-4 h-9">
            {busy ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
            ) : (
              <RefreshCw className="h-4 w-4 animate-spin" aria-hidden />
            )}
            Try again
          </button>
        </div>
      </div>
    );
  }

  if (!snapshot) return null;
  const system = snapshot.system;
  if (!system) return null;

  const ledger = snapshot.ledger;
  const usageLedger = snapshot.usageLedger;
  const jev = snapshot.jev ?? null;
  const savant = snapshot.savant ?? null;
  const laya = snapshot.laya ?? null;
  const rssMb = snapshot.process ? Math.round(snapshot.process.rssBytes / (1024 * 1024)) : null;
  const budget = snapshot.budget ?? null;
  const tone = ledger ? spendTone(ledger.percent, ledger.exhausted) : 'neutral';
  const status = ledger && jev ? healthStatus({ ledger, jev, budget, savant }) : 'Ops data incomplete';
  const statusTone = status.startsWith('Healthy') ? 'good' : status.startsWith('Busy') ? 'warn' : 'bad';
  const manifest = system.manifest ? manifestInfo(system.manifest) : system.ready ? healthManifest(system.ready) : null;
  const totals = system.texts ?? null;
  const savantCap = savant?.budget.capUsd ?? null;
  const savantPercent =
    savantCap != null && savantCap > 0
      ? Math.min(100, Math.round(((savant?.budget.spentUsd ?? 0) / savantCap) * 10000) / 100)
      : 0;
  const savantTone = savant?.budget.exhausted ? 'red' : spendTone(savantPercent, false);
  const savantCacheHit =
    savant?.today && savant.today.inputTokens > 0
      ? Math.round((savant.today.cachedInputTokens / savant.today.inputTokens) * 10000) / 10000
      : 0;
  const events = snapshot.events.length
    ? snapshot.events
    : (jev?.events ?? []).map((event) => ({
        at: event.at,
        provider: 'jev' as const,
        kind: event.kind,
        detail: null,
      }));

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-6 sm:py-8">
      <header className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <div className="mb-1 flex items-center gap-2 text-xs uppercase tracking-wider text-fg-muted">
            <Activity className="h-3.5 w-3.5" aria-hidden />
            Internal operations
          </div>
          <h1 className="text-2xl font-semibold text-fg">Ilm operations</h1>
          <p className="mt-1 max-w-2xl text-sm text-fg-muted">
            Plain-language status for the public site, Jev spend, and the API. Data is server-side and refreshed on
            demand.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-2 text-xs text-fg-muted">
            <input
              type="checkbox"
              checked={autoRefresh}
              onChange={(event) => setAutoRefresh(event.target.checked)}
              className="h-3.5 w-3.5 accent-[var(--accent)]"
            />
            Refresh every 30s
          </label>
          <button
            type="button"
            onClick={() => void load()}
            disabled={busy}
            className="btn btn-secondary inline-flex h-9 items-center gap-2"
          >
            {busy ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
            ) : (
              <RefreshCw className="h-4 w-4" aria-hidden />
            )}
            Refresh
          </button>
          <button type="button" onClick={() => void lock()} className="btn btn-secondary inline-flex h-9">
            <Trash2 className="h-4 w-4" aria-hidden />
            Lock
          </button>
        </div>
      </header>

      <div className="mb-4 flex flex-wrap items-center gap-2 text-xs text-fg-muted">
        <StatusPill tone={statusTone}>{status}</StatusPill>
        {ledger?.exhausted ? <StatusPill tone="bad">Serving derived</StatusPill> : null}
        {jev?.busyRejections ? (
          <StatusPill tone="warn">{formatNumber(jev.busyRejections)} busy rejections</StatusPill>
        ) : null}
        {jev?.providerErrors ? (
          <StatusPill tone="bad">{formatNumber(jev.providerErrors)} provider errors</StatusPill>
        ) : null}
        <span className="ms-auto">
          As of{' '}
          {updatedAt
            ? updatedAt.toLocaleTimeString('en-US', {
                hour: '2-digit',
                minute: '2-digit',
                second: '2-digit',
              })
            : '—'}{' '}
          · {snapshot?.generatedAt ? `data ${formatTime(snapshot.generatedAt)}` : 'data time unavailable'}
        </span>
      </div>

      {snapshot?.systemError || snapshot?.metricsError || snapshot?.budgetError ? (
        <div className="mb-4 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-300">
          Some sources are unavailable:{' '}
          {[snapshot?.systemError, snapshot?.metricsError, snapshot?.budgetError].filter(Boolean).join(' · ')}
        </div>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-2">
        <Card
          title="Today’s AI spend"
          aside={
            <StatusPill tone={ledger?.exhausted ? 'bad' : savant?.budget.exhausted ? 'warn' : 'good'}>
              {ledger?.exhausted ? 'Jev cap reached' : savant?.budget.exhausted ? 'Savant cap reached' : 'Within caps'}
            </StatusPill>
          }
        >
          <div className="space-y-3">
            <div>
              <div className="flex flex-wrap items-end justify-between gap-2">
                <div>
                  <p className="text-xs text-fg-muted">Jev spend</p>
                  <p className="text-lg font-semibold text-fg">
                    {formatUsd(ledger?.spentUsd)}{' '}
                    <span className="text-sm font-normal text-fg-muted">of {formatUsd(ledger?.limitUsd)}</span>
                  </p>
                </div>
                <span className="font-mono text-sm text-fg-muted">
                  {ledger ? `${Math.round(ledger.percent)}%` : '—'}
                </span>
              </div>
              {ledger?.available ? (
                <SpendBar
                  percent={ledger.percent}
                  tone={tone}
                  label="Jev vs daily cap"
                  ariaLabel="Jev spend as a percentage of the daily cap"
                />
              ) : (
                <p className="text-xs text-fg-muted">
                  Ledger unavailable
                  {snapshot?.ledger?.error ? `: ${snapshot.ledger.error}` : '.'}
                </p>
              )}
            </div>

            <div className="border-t border-line-soft pt-3">
              <div className="flex flex-wrap items-end justify-between gap-2">
                <div>
                  <p className="text-xs text-fg-muted">Savant spend</p>
                  <p className="text-lg font-semibold text-fg">
                    {formatUsd(savant?.budget.spentUsd)}{' '}
                    <span className="text-sm font-normal text-fg-muted">
                      of {savantCap != null ? formatUsd(savantCap) : 'no cap'}
                    </span>
                  </p>
                </div>
                <span className="font-mono text-sm text-fg-muted">
                  {savant ? (savantCap != null ? `${Math.round(savantPercent)}%` : 'no cap') : '—'}
                </span>
              </div>
              {savant ? (
                <SpendBar
                  percent={savantPercent}
                  tone={savantTone}
                  label="Savant vs configured cap"
                  ariaLabel="Savant spend as a percentage of the configured cap"
                />
              ) : (
                <p className="text-xs text-fg-muted">Savant telemetry unavailable</p>
              )}
              <p className="text-[11px] text-fg-faint">
                {savant?.today
                  ? 'Shared UTC-day ledger.'
                  : savant
                    ? 'Shared ledger unavailable; showing this process since boot.'
                    : 'Savant is not configured in this process.'}
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line-soft pt-3 text-xs">
              <span className="text-fg-muted">Combined spend (caps are separate)</span>
              <span className="font-mono text-fg">
                {formatUsd((ledger?.spentUsd ?? 0) + (savant?.budget.spentUsd ?? 0))}
              </span>
            </div>
            <p className="text-[11px] text-fg-faint">
              Jev cap: {formatUsd(ledger?.limitUsd)} · Savant cap:{' '}
              {savantCap != null ? formatUsd(savantCap) : 'not configured'}. Overage is logged, not silently allowed.
            </p>
          </div>
        </Card>

        <Card
          title="AI health"
          aside={<StatusPill tone={statusTone}>{status.startsWith('Healthy') ? 'Good' : 'Attention'}</StatusPill>}
        >
          <dl className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
            <HealthStat label="Provider errors" value={jev ? formatNumber(jev.providerErrors) : '—'} />
            <HealthStat label="Busy rejections" value={jev ? formatNumber(jev.busyRejections) : '—'} />
            <HealthStat label="Budget refusals" value={jev ? formatNumber(jev.budgetExhausted) : '—'} />
            <HealthStat label="Queue wait" value={jev ? `${formatNumber(Math.round(jev.queueWaitMs / 1000))}s` : '—'} />
          </dl>
          <dl className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
            <HealthStat label="Savant success" value={savant ? formatNumber(savant.outcomes.success) : '—'} />
            <HealthStat label="Savant derived" value={savant ? formatNumber(savant.outcomes.derived) : '—'} />
            <HealthStat
              label="Savant budget/rate"
              value={savant ? formatNumber(savant.outcomes.budget + savant.outcomes.rate_limit) : '—'}
            />
            <HealthStat label="Savant errors" value={savant ? formatNumber(savant.outcomes.error) : '—'} />
          </dl>
          <div className="flex flex-wrap gap-2 text-[11px] text-fg-faint">
            <StatusPill tone={laya?.enabled ? 'good' : 'muted'}>
              Laya: {laya ? (laya.enabled ? 'Enabled' : 'Disabled') : 'Unavailable'}
            </StatusPill>
            <StatusPill tone="muted">
              Laya calls:{' '}
              {laya
                ? formatNumber(laya.callsByOutcome.success + laya.callsByOutcome.error + laya.callsByOutcome.cache_hit)
                : '—'}
            </StatusPill>
            <StatusPill tone="muted">Laya cost: {laya ? formatUsd(laya.costUsd) : '—'}</StatusPill>
          </div>
          <p className="text-xs text-fg-muted">
            Counters are since this API process started, not 1h/24h windows. With more than one machine, each process
            has its own counters; the totals here are per process.
          </p>
          <div className="flex flex-wrap gap-2 text-[11px] text-fg-faint">
            <StatusPill tone="muted">
              Jev calls: {jev ? formatNumber(jev.callsByOutcome.jev + jev.callsByOutcome.laya) : '—'}
            </StatusPill>
            <StatusPill tone="muted">Derived: {jev ? formatNumber(jev.callsByOutcome.derived) : '—'}</StatusPill>
            <StatusPill tone="muted">
              Provider errors: {jev ? formatNumber(jev.callsByOutcome.provider_error) : '—'}
            </StatusPill>
          </div>
        </Card>

        <Card
          title="AI cost by feature"
          aside={<StatusPill tone="muted">Aggregated</StatusPill>}
        >
          <FeatureCostTable rows={snapshot.costByFeature} />
          <p className="text-[11px] text-fg-faint">
            Costs and call counts are daily/7d SQL roll-ups. Laya appears as its own row even at $0.
          </p>
        </Card>

        <Card title="Reader usage by feature" aside={<StatusPill tone="muted">Counts only</StatusPill>}>
          <FeatureUsageTable rows={snapshot.usageByFeature} />
          <p className="text-[11px] text-fg-faint">
            No raw query text, passages, IPs, emails, or user IDs are included.
          </p>
        </Card>

        <Card title="Efficiency & caps" aside={<StatusPill tone="muted">Separate budgets</StatusPill>}>
          <EfficiencyPanel efficiency={snapshot.efficiency} savant={snapshot.savant} />
        </Card>

        <Card title="Judge routing" aside={<StatusPill tone="muted">Per process</StatusPill>}>
          <JudgeRoutingPanel routing={snapshot.judgeRouting} telemetry={snapshot.judgeTelemetry} />
        </Card>

        {snapshot.searchFastPath ? (
          <Card title="Search fast paths" aside={<StatusPill tone="muted">Counts only</StatusPill>}>
            <dl className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
              <HealthStat label="Suggest requests" value={formatNumber(snapshot.searchFastPath.suggest.requests)} />
              <HealthStat label="Suggest cache hit" value={`${snapshot.searchFastPath.suggest.hitRatePct}%`} />
              <HealthStat label="Suggest p50 / p95" value={`${snapshot.searchFastPath.suggest.p50Ms} ms / ${snapshot.searchFastPath.suggest.p95Ms} ms`} />
              <HealthStat label="Fulltext cache hit" value={`${snapshot.searchFastPath.fulltextCache.hitRatePct}%`} />
              <HealthStat label="Judge cache hits" value={formatNumber(snapshot.searchFastPath.judgeCacheHits)} />
              <HealthStat label="Jev calls avoided" value={formatNumber(snapshot.searchFastPath.jevCallsAvoided)} />
              <HealthStat label="Static expansions" value={formatNumber(snapshot.searchFastPath.staticExpansionUsed)} />
              <HealthStat label="Derived vs Jev" value={snapshot.efficiency ? `${Math.round(snapshot.efficiency.jevDerivedShare)}% derived` : '—'} />
            </dl>
            <p className="mt-2 text-[11px] text-fg-faint">
              Per-process counters; no raw queries, IPs, or user IDs. See the reader-usage note above.
            </p>
          </Card>
        ) : null}

        <Card
          title="Jev ledger telemetry"
          aside={
            <StatusPill tone={usageLedger?.failures ? 'bad' : 'muted'}>
              {usageLedger ? `${usageLedger.failures} failures` : 'Unavailable'}
            </StatusPill>
          }
        >
          {usageLedger?.lastError ? (
            <>
              <dl className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
                <HealthStat label="Failures" value={formatNumber(usageLedger.failures)} />
                <HealthStat label="Last code" value={usageLedger.lastError.code} />
                <HealthStat label="Feature / outcome" value={`${usageLedger.lastError.feature} / ${usageLedger.lastError.outcome}`} />
                <HealthStat label="Requested tokens" value={`${formatNumber(usageLedger.lastError.requestedInputTokens)} / ${formatNumber(usageLedger.lastError.requestedOutputTokens)}`} />
              </dl>
              <dl className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
                <HealthStat label="Clamped tokens" value={`${formatNumber(usageLedger.lastError.inputTokens)} / ${formatNumber(usageLedger.lastError.outputTokens)}`} />
                <HealthStat label="Requested cost / ms" value={`${formatNumber(usageLedger.lastError.requestedCostCents)} / ${formatNumber(usageLedger.lastError.requestedLatencyMsSum)}`} />
                <HealthStat label="Clamped cost / ms" value={`${formatNumber(usageLedger.lastError.costCents)} / ${formatNumber(usageLedger.lastError.latencyMsSum)}`} />
                <HealthStat label="At" value={new Date(usageLedger.lastError.at).toLocaleTimeString()} />
              </dl>
              <p className="text-[11px] text-fg-faint">
                Requested values are the original ledger input; clamped values are the Int32-safe row.
                Failures are counted in this process and surfaced in the event feed; they never alter the
                judge result.
              </p>
            </>
          ) : (
            <p className="text-sm text-fg-muted">
              No Jev feature-ledger write failures since this process started.
            </p>
          )}
        </Card>

        <Card
          title="Savant deep reads"
          aside={
            <StatusPill tone="muted">
              {savant?.today ? `${formatNumber(savant.today.calls)} today` : savant ? 'No ledger row' : 'Unavailable'}
            </StatusPill>
          }
        >
          {savant?.today ? (
            <>
              <dl className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
                <HealthStat label="Deep reads" value={formatNumber(savant.today.calls)} />
                <HealthStat label="Savant" value={formatNumber(savant.today.savantCalls)} />
                <HealthStat label="Derived" value={formatNumber(savant.today.derivedCalls)} />
                <HealthStat label="Cached reads" value={formatNumber(savant.today.cachedCalls)} />
              </dl>
              <dl className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
                <HealthStat label="Passages read" value={formatNumber(savant.today.passagesRead)} />
                <HealthStat label="Findings" value={formatNumber(savant.today.findingsCount)} />
                <HealthStat label="Input tokens" value={formatNumber(savant.today.inputTokens)} />
                <HealthStat label="Cached tokens" value={formatNumber(savant.today.cachedInputTokens)} />
              </dl>
              <dl className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
                <HealthStat label="Output tokens" value={formatNumber(savant.today.outputTokens)} />
                <HealthStat label="Prefix cache hit" value={`${Math.round(savantCacheHit * 100)}%`} />
                <HealthStat label="Est. cost" value={formatUsd(savant.budget.spentUsd)} />
                <HealthStat
                  label="Avg latency"
                  value={`${Math.round(savant.today.latencyMsSum / Math.max(1, savant.today.calls))} ms`}
                />
              </dl>
              <p className="text-[11px] text-fg-faint">
                Budget/rate-limit/error refusals since process start:{' '}
                {formatNumber(savant.outcomes.budget + savant.outcomes.rate_limit + savant.outcomes.error)}.{' '}
                {savant.budget.refused} budget refusals; cap{' '}
                {savant.budget.capUsd != null ? formatUsd(savant.budget.capUsd) : 'not configured'}.
              </p>
            </>
          ) : (
            <p className="text-sm text-fg-muted">
              {savant ? 'No Savant usage row for today yet.' : 'Savant telemetry unavailable.'}
            </p>
          )}
        </Card>

        <Card
          title="Laya"
          aside={
            <StatusPill tone={laya?.enabled ? 'good' : 'muted'}>
              {laya?.enabled ? 'Enabled' : laya ? 'Disabled' : 'Unavailable'}
            </StatusPill>
          }
        >
          {laya?.enabled ? (
            <>
              <p>{layaStatusLabel(laya)}</p>
              <p className="text-xs text-fg-muted">{laya.reason}</p>
              <dl className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
                <HealthStat label="Calls" value={formatNumber(laya.calls)} />
                <HealthStat label="Success" value={formatNumber(laya.success)} />
                <HealthStat label="Errors" value={formatNumber(laya.errors)} />
                <HealthStat label="Cache hits" value={formatNumber(laya.cacheHits)} />
                <HealthStat label="Cost" value={formatUsd(laya.costUsd)} />
                <HealthStat
                  label="Avg latency"
                  value={`${Math.round(laya.latencyMsSum / Math.max(1, laya.calls))} ms`}
                />
                <HealthStat
                  label="Latency p50 / p95"
                  value={
                    laya.latencyP50Ms != null && laya.latencyP95Ms != null
                      ? `${laya.latencyP50Ms} / ${laya.latencyP95Ms} ms`
                      : '—'
                  }
                />
                <HealthStat label="Circuit" value={laya.circuit} />
                <HealthStat label="In flight" value={formatNumber(laya.inFlight)} />
                <HealthStat
                  label="Consecutive failures"
                  value={formatNumber(laya.consecutiveFailures)}
                />
                <HealthStat label="Sidecar configured" value={laya.sidecarConfigured ? 'Yes' : 'No'} />
                <HealthStat
                  label="Cost-per-call configured"
                  value={laya.costPerCallConfigured ? 'Yes' : 'No'}
                />
                <HealthStat
                  label="Daily rollup"
                  value={
                    laya.daily
                      ? `${formatNumber(laya.daily.calls)} calls · ${formatUsd(laya.daily.costUsd)}`
                      : '—'
                  }
                />
              </dl>
              <p className="text-[11px] text-fg-faint">
                Counts are since this API process started unless the daily rollup row is shown. Local ONNX is $0
                unless LAYA_COST_PER_CALL_USD is configured for a billed sidecar.
              </p>
            </>
          ) : laya ? (
            <>
              <p>Disabled in production by ALLOW_LAYA guard</p>
              <p className="text-xs text-fg-muted">{laya.disabledReason ?? laya.reason}</p>
              <dl className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
                <HealthStat label="ALLOW_LAYA" value={laya.guardFlags.ALLOW_LAYA ?? 'unset'} />
                <HealthStat
                  label="LOCAL_JUDGE_ENABLED"
                  value={laya.guardFlags.LOCAL_JUDGE_ENABLED ?? 'unset'}
                />
                <HealthStat label="Sidecar configured" value={laya.sidecarConfigured ? 'Yes' : 'No'} />
                <HealthStat
                  label="Cost-per-call configured"
                  value={laya.costPerCallConfigured ? 'Yes' : 'No'}
                />
                <HealthStat label="Calls" value={formatNumber(laya.calls)} />
                <HealthStat label="Success" value={formatNumber(laya.success)} />
                <HealthStat label="Errors" value={formatNumber(laya.errors)} />
                <HealthStat label="Cache hits" value={formatNumber(laya.cacheHits)} />
                <HealthStat label="Cost" value={formatUsd(laya.costUsd)} />
                <HealthStat label="Circuit" value={laya.circuit} />
                <HealthStat label="In flight" value={formatNumber(laya.inFlight)} />
                <HealthStat
                  label="Consecutive failures"
                  value={formatNumber(laya.consecutiveFailures)}
                />
              </dl>
              <p className="text-[11px] text-fg-faint">
                Laya is separate from Jev and Savant; it shares no cap and its spend is $0 while disabled.
              </p>
            </>
          ) : (
            <p className="text-sm text-fg-muted">Laya status unavailable.</p>
          )}
        </Card>

        <Card title="Reader experience" aside={<StatusPill tone="muted">Per process</StatusPill>}>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[34rem] text-xs">
              <thead className="text-fg-muted">
                <tr>
                  <th className="pb-1 text-start font-normal">Route</th>
                  <th className="pb-1 text-end font-normal">429s</th>
                  <th className="pb-1 text-end font-normal">Calls</th>
                  <th className="pb-1 text-end font-normal">Errors</th>
                  <th className="pb-1 text-end font-normal">p95</th>
                </tr>
              </thead>
              <tbody>
                {(snapshot?.metrics?.endpoints ?? [])
                  .filter((endpoint) => /search|recommendations|texts|weigh|cross-examine/.test(endpoint.route))
                  .slice(0, 8)
                  .map((endpoint) => (
                    <tr key={endpoint.route} className="border-t border-line-soft">
                      <td className="py-1 font-mono text-fg-muted">{endpoint.route}</td>
                      <td className="py-1 text-end font-mono tabular-nums">
                        {snapshot?.metrics?.rateLimits.byRoute.find((hit) => hit.route === endpoint.route)?.hits ?? 0}
                      </td>
                      <td className="py-1 text-end font-mono tabular-nums">{formatNumber(endpoint.calls)}</td>
                      <td className="py-1 text-end font-mono tabular-nums">{formatNumber(endpoint.errors)}</td>
                      <td className="py-1 text-end font-mono tabular-nums">{Math.round(endpoint.p95Ms)} ms</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
          <p className="text-[11px] text-fg-faint">
            Keyed vs anonymous is shown for Jev calls below; route-level 429s are aggregated. Derived-vs-Jev is across
            all Jev-capable routes, not per route.
          </p>
          <div className="flex flex-wrap gap-2 text-[11px] text-fg-faint">
            <StatusPill tone="muted">Jev key calls: {jev ? formatNumber(jev.callsByPriority.key) : '—'}</StatusPill>
            <StatusPill tone="muted">Jev anon calls: {jev ? formatNumber(jev.callsByPriority.anon) : '—'}</StatusPill>
            <StatusPill tone="muted">
              Derived share:{' '}
              {jev
                ? `${Math.round((jev.callsByOutcome.derived / Math.max(1, jev.callsByOutcome.jev + jev.callsByOutcome.laya + jev.callsByOutcome.derived)) * 100)}%`
                : '—'}
            </StatusPill>
          </div>
        </Card>

        <Card
          title="Quotas & licenses"
          aside={
            <StatusPill tone="muted">
              {snapshot?.quotas?.available && snapshot?.licenses?.available ? 'Available' : 'Partial'}
            </StatusPill>
          }
        >
          <dl className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
            <HealthStat
              label="Tracked keys"
              value={snapshot?.quotas?.available ? formatNumber(snapshot.quotas.trackedKeys) : '—'}
            />
            <HealthStat
              label="Quota used"
              value={snapshot?.quotas?.available ? formatNumber(snapshot.quotas.usedTotal) : '—'}
            />
            <HealthStat
              label="Licenses"
              value={snapshot?.licenses?.available ? formatNumber(snapshot.licenses.total) : '—'}
            />
            <HealthStat
              label="Active licenses"
              value={snapshot?.licenses?.available ? formatNumber(snapshot.licenses.active) : '—'}
            />
          </dl>
          <p className="text-[11px] text-fg-faint">
            {snapshot?.quotas?.available && snapshot?.licenses?.available
              ? `Revoked: ${formatNumber(snapshot.licenses.revoked)} · Free: ${formatNumber(snapshot.licenses.free)}. Counts are daily aggregate keys and license statuses; no key material or user identifiers are shown.`
              : 'Quota or license data is unavailable for this process; the aggregate counters will appear when the API and database are reachable.'}
          </p>
        </Card>

        <Card title="Cache & traffic" aside={<StatusPill tone="muted">Optional</StatusPill>}>
          <div className="flex items-start gap-3 rounded-xl border border-line bg-bg/40 p-3">
            <Cloud className="mt-0.5 h-4 w-4 shrink-0 text-fg-muted" aria-hidden />
            <div className="text-xs text-fg-muted">
              <p className="font-medium text-fg">Cloudflare analytics not connected</p>
              <p className="mt-1">
                Configure the optional Cloudflare integration on the web app to enable cache hit rate, requests, unique
                visitors, origin bytes, top paths, and origin error rate. Until then this card stays deliberately blank
                rather than inventing numbers.
              </p>
              <a
                href="https://dash.cloudflare.com/"
                target="_blank"
                rel="noreferrer"
                className="mt-2 inline-flex items-center gap-1 text-accent hover:underline"
              >
                Open Cloudflare dashboard <ExternalLink className="h-3 w-3" aria-hidden />
              </a>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2 text-[11px] text-fg-faint sm:grid-cols-4">
            <span>Cache hit: —</span>
            <span>Requests: —</span>
            <span>Visitors: —</span>
            <span>Origin MB: —</span>
            <span>Top paths: —</span>
            <span>Origin error rate: —</span>
          </div>
        </Card>

        <Card
          title="System health"
          aside={
            <StatusPill tone={snapshot?.system ? 'good' : 'warn'}>
              {snapshot?.system ? 'Connected' : 'Partial'}
            </StatusPill>
          }
        >
          <dl className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
            <HealthStat label="API health" value={snapshot?.system?.health ? 'Up' : 'Unavailable'} />
            <HealthStat label="API ready" value={snapshot?.system?.ready ? 'Ready' : 'Unavailable'} />
            <HealthStat label="RSS" value={rssMb != null ? `${rssMb} MB` : '—'} />
            <HealthStat label="CPU" value="—" />
            <HealthStat label="Memory limit" value={memoryLimitLabel(snapshot?.process?.memoryLimitMb)} />
            <HealthStat label="Machines" value={machineCount(snapshot)} />
          </dl>
          <div className="grid gap-2 text-xs text-fg-muted sm:grid-cols-2">
            <p>
              <span className="text-fg-muted">Manifest:</span> {manifestLabel(manifest)}
              {manifest?.stale ? <span className="ms-1 text-amber-600">stale</span> : null}
              {manifest?.partial ? <span className="ms-1 text-amber-600">partial</span> : null}
            </p>
            <p>
              <span className="text-fg-muted">Corpus:</span> {corpusLabel(totals)}
            </p>
          </div>
          <p className="text-[11px] text-fg-faint">
            RSS is process memory from the API’s own metrics. CPU and the exact Fly memory limit appear only when
            configured; otherwise the memory row reads “optional (Fly)” rather than guessing.
          </p>
        </Card>

        <Card title="Recent events" aside={<StatusPill tone="muted">Last 20</StatusPill>}>
          <EventList events={events} />
          <div className="flex flex-wrap gap-2 text-[11px] text-fg-faint">
            <a
              href="https://fly.io/apps/ilm-api/logs"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-accent hover:underline"
            >
              Fly logs <ExternalLink className="h-3 w-3" aria-hidden />
            </a>
            <a
              href="https://dash.cloudflare.com/"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-accent hover:underline"
            >
              Cloudflare <ExternalLink className="h-3 w-3" aria-hidden />
            </a>
          </div>
        </Card>

        <Card title="Quick links">
          <div className="grid gap-2 text-xs sm:grid-cols-2">
            <QuickLink href="https://fly.io/apps/ilm-api/monitoring" label="Fly dashboard" />
            <QuickLink href="https://dash.cloudflare.com/" label="Cloudflare analytics" />
            <QuickLink href="https://github.com/jweezy119/Ilm/actions" label="GitHub Actions" />
            <QuickLink href="/api/ops/overview" label="Raw ops JSON (requires session)" />
            <QuickLink href="/metrics" label="Metrics (internal/edge only)" />
          </div>
        </Card>
      </div>

      <footer className="mt-5 text-[11px] text-fg-faint">
        Built for the Ilm operator. No secrets, raw IPs, query text, or key material are displayed. If more than one API
        machine is running, per-process counters and caches can differ; the ledger remains shared.
      </footer>
    </div>
  );
}

function HealthStat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-fg-muted">{label}</dt>
      <dd className="font-mono text-fg">{value}</dd>
    </div>
  );
}

function QuickLink({ href, label }: { href: string; label: string }) {
  return (
    <a
      href={href}
      className="flex items-center justify-between gap-2 rounded-lg border border-line bg-bg/40 px-2.5 py-2 hover:border-accent/40"
    >
      <span>{label}</span>
      <ChevronRight className="h-3.5 w-3.5 shrink-0 text-fg-faint" aria-hidden />
    </a>
  );
}

function machineCount(snapshot: OpsSnapshot | null): string {
  const health = snapshot?.system?.health as {
    data?: { ha?: { expectedApiInstances?: number } };
  } | null;
  const count = health?.data?.ha?.expectedApiInstances;
  return typeof count === 'number' ? `${count} expected` : '—';
}
