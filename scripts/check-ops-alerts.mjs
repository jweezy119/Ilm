#!/usr/bin/env node
/**
 * Small scheduled ops checker for Jev ledger alerts and Savant daily-spend
 * thresholds.
 *
 * It reads only the admin-gated /api/admin/ops JSON (or a fixture with
 * --ops-file), computes deltas since the previous run, and logs alerts to
 * stderr. The workflow opens or updates a GitHub Issue with GITHUB_TOKEN; this
 * script has no webhook dependency. No new dependencies.
 * /api/admin/ops already carries the Jev counters and the SQL daily roll-up, so
 * the checker does not need /metrics or an edge secret.
 * Secrets are environment-only:
 *
 *   OPS_ADMIN_TOKEN           x-admin-token value for /api/admin/ops
 *
 * Dry run:
 *   node scripts/check-ops-alerts.mjs --dry-run \
 *     --ops-file /tmp/ops.json
 */

import { readFile, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const DEFAULT_STATE = '.ops-alerts-state.json';
const LEDGER_THRESHOLDS = [50, 80];

/**
 * Derive the counters evaluateAlerts needs from /api/admin/ops. Jev exposes
 * providerErrors/budgetExhausted/busyRejections directly; total calls is the
 * sum of its outcome buckets. Savant spend comes from the SQL daily roll-up in
 * data.savant.today / data.savant.budget, not from these gauges.
 */
export function countersFromOps(ops) {
  const jev = ops?.data?.jev ?? {};
  const callsByOutcome = jev.callsByOutcome ?? {};
  const calls = Object.values(callsByOutcome).reduce(
    (sum, value) => sum + (Number.isFinite(Number(value)) ? Number(value) : 0),
    0,
  );
  return {
    providerErrors: Number(jev.providerErrors ?? 0),
    budgetExhausted: Number(jev.budgetExhausted ?? 0),
    busyRejections: Number(jev.busyRejections ?? 0),
    calls,
  };
}

export function emptyState() {
  return {
    version: 1,
    lastRun: null,
    counters: null,
    providerStreak: 0,
    spendAlerted: {},
    savantSpendAlerted: {},
  };
}

export function loadState(filePath) {
  try {
    return { ...emptyState(), ...(JSON.parse(readFileSync(filePath, 'utf8')) ?? {}) };
  } catch {
    return emptyState();
  }
}

function delta(current, previous) {
  if (previous == null) return 0;
  return Math.max(0, current - previous);
}

function appendSpendAlert(spendAlerted, day, threshold) {
  spendAlerted[day] ??= [];
  if (!spendAlerted[day].includes(String(threshold))) spendAlerted[day].push(String(threshold));
}

export function evaluateAlerts({ counters, ledger, savant = null, searchFastPath = null, previous, now, config = {} }) {
  const sustainedRuns = config.sustainedRuns ?? 2;
  const minBusyDelta = config.minBusyDelta ?? 1;
  const day = ledger?.day ?? new Date(now).toISOString().slice(0, 10);
  const prevCounters = previous?.counters ?? null;
  const restarted =
    Boolean(prevCounters) &&
    (counters.providerErrors < prevCounters.providerErrors ||
      counters.budgetExhausted < prevCounters.budgetExhausted ||
      counters.busyRejections < prevCounters.busyRejections);

  const providerDelta = delta(counters.providerErrors, prevCounters?.providerErrors);
  const budgetDelta = delta(counters.budgetExhausted, prevCounters?.budgetExhausted);
  const busyDelta = delta(counters.busyRejections, prevCounters?.busyRejections);

  const providerStreak = restarted ? 0 : (previous?.providerStreak ?? 0) + (providerDelta > 0 ? 1 : 0);

  const alerts = [];
  const push = (alert) => alerts.push(alert);
  const spendAlerted = { ...(previous?.spendAlerted ?? {}) };
  const savantSpendAlerted = { ...(previous?.savantSpendAlerted ?? {}) };

  if (providerDelta > 0 && providerStreak >= sustainedRuns) {
    push({
      id: 'jev-provider-degraded',
      severity: 'warning',
      title: 'Jev provider degraded; derived fallback active',
      message: `${providerDelta} new provider error(s) in the last check window.`,
    });
  }

  if (budgetDelta > 0) {
    push({
      id: 'jev-budget-exhausted',
      severity: 'critical',
      title: 'Daily Jev budget exhausted',
      message: `${budgetDelta} new budget refusal(s) in the last check window.`,
    });
  }

  if (busyDelta >= minBusyDelta) {
    push({
      id: 'jev-busy-saturation',
      severity: 'warning',
      title: "Semaphore saturation; anonymous traffic being 429'd",
      message: `${busyDelta} new busy rejection(s) in the last check window.`,
    });
  }

  if (ledger?.available && Number.isFinite(ledger.percent)) {
    for (const threshold of LEDGER_THRESHOLDS) {
      if (ledger.percent >= threshold && !(previous?.spendAlerted?.[day] ?? []).includes(String(threshold))) {
        push({
          id: `jev-spend-${threshold}`,
          severity: threshold >= 80 ? 'critical' : 'warning',
          title: `Approaching Jev daily cap (${threshold}%)`,
          message: `${Math.round(ledger.percent)}% of today’s cap used (${formatUsd(ledger.spentUsd)} of ${formatUsd(ledger.limitUsd)}).`,
        });
        appendSpendAlert(spendAlerted, day, threshold);
      }
    }
  }

  const savantCap = savant?.budget?.capUsd;
  const savantSpent = savant?.today?.costUsd ?? savant?.budget?.spentUsd ?? 0;
  if (savant?.available && Number.isFinite(savantCap) && savantCap > 0 && Number.isFinite(savantSpent)) {
    const savantPercent = Math.round((savantSpent / savantCap) * 100);
    for (const threshold of LEDGER_THRESHOLDS) {
      if (savantPercent >= threshold && !(savantSpendAlerted[day] ?? []).includes(String(threshold))) {
        push({
          id: `savant-spend-${threshold}`,
          severity: threshold >= 80 ? 'critical' : 'warning',
          title: `Approaching Savant daily cap (${threshold}%)`,
          message: `${Math.round(savantPercent)}% of today’s Savant cap used (${formatUsd(savantSpent)} of ${formatUsd(savantCap)}).`,
        });
        appendSpendAlert(savantSpendAlerted, day, threshold);
      }
    }
  }

  // Search fast paths (Phase 1): sample-gated so a quiet process or a fresh
  // deploy (counters reset) cannot trip these on noise.
  const suggest = searchFastPath?.suggest;
  if (suggest && Number(suggest.samples) >= 50 && Number(suggest.p95Ms) > 1500) {
    push({
      id: 'search-suggest-latency',
      severity: 'warning',
      title: 'Suggest p95 latency above 1500ms',
      message: `Suggest p95 is ${Math.round(Number(suggest.p95Ms))}ms over ${suggest.samples} samples; the literal fast path should be far cheaper.`,
    });
  }
  if (suggest && Number(suggest.requests) >= 200 && Number(suggest.hitRatePct) < 5) {
    push({
      id: 'search-suggest-cache-ineffective',
      severity: 'warning',
      title: 'Suggest cache hit rate below 5%',
      message: `${suggest.requests} suggest requests at ${Math.round(Number(suggest.hitRatePct))}% cache hits; check prefix normalization/fingerprint churn.`,
    });
  }
  const fulltext = searchFastPath?.fulltextCache;
  const fulltextTotal = fulltext ? Number(fulltext.hits ?? 0) + Number(fulltext.misses ?? 0) : 0;
  if (fulltext && fulltextTotal >= 200 && Number(fulltext.hitRatePct) < 5) {
    push({
      id: 'search-fulltext-cache-ineffective',
      severity: 'warning',
      title: 'Fulltext search cache hit rate below 5%',
      message: `${fulltextTotal} fulltext lookups at ${Math.round(Number(fulltext.hitRatePct))}% hits; check cache sizing (SEARCH_CACHE_*) and fingerprint stability.`,
    });
  }

  return { alerts, providerStreak: restarted ? 0 : providerStreak, spendAlerted, savantSpendAlerted };
}

function formatUsd(value) {
  if (value == null || !Number.isFinite(value)) return '—';
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(value);
}

function updateState({ counters, providerStreak, spendAlerted, savantSpendAlerted, now }) {
  return {
    version: 1,
    lastRun: new Date(now).toISOString(),
    counters,
    providerStreak,
    spendAlerted,
    savantSpendAlerted,
  };
}

export async function sendAlerts(alerts, dryRun = false) {
  if (alerts.length === 0) return;
  if (dryRun) {
    for (const alert of alerts)
      console.error(`OPS_ALERT_DRY_RUN ${alert.severity} ${alert.id}: ${alert.title} — ${alert.message}`);
    return;
  }
  for (const alert of alerts)
    console.error(`OPS_ALERT ${alert.severity} ${alert.id}: ${alert.title} — ${alert.message}`);
}

function argValue(args, name) {
  const inline = args.find((arg) => arg.startsWith(`${name}=`));
  if (inline) return inline.slice(name.length + 1);
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : undefined;
}

async function main() {
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run');
  const json = args.includes('--json');
  const metricsFile = argValue(args, '--metrics-file');
  const opsFile = argValue(args, '--ops-file');
  const stateFile = argValue(args, '--state-file') ?? process.env.OPS_STATE_FILE ?? DEFAULT_STATE;

  if (args.includes('--help') || args.includes('-h')) {
    console.log(`Usage: node scripts/check-ops-alerts.mjs [--dry-run] [--json] [--ops-file F] [--state-file F]

Environment:
  OPS_ADMIN_TOKEN           x-admin-token value for /api/admin/ops
  OPS_BASE_URL              API base URL (default https://ilm-api.fly.dev)
  OPS_API_BASE_URL          legacy alias for OPS_BASE_URL
  OPS_STATE_FILE            previous-counter state path (default ${DEFAULT_STATE})
`);
    return 0;
  }

  if (metricsFile) {
    console.error('--metrics-file is no longer supported; /api/admin/ops includes the Jev counters. Use --ops-file for a fixture.');
    return 2;
  }

  let ops;
  if (opsFile) {
    ops = JSON.parse(await readFile(opsFile, 'utf8'));
  } else {
    const base = (process.env.OPS_BASE_URL ?? process.env.OPS_API_BASE_URL ?? 'https://ilm-api.fly.dev').replace(/\/$/, '');
    if (!process.env.OPS_ADMIN_TOKEN) {
      console.error('Set OPS_ADMIN_TOKEN for /api/admin/ops (or use --ops-file).');
      return 2;
    }
    const opsResponse = await fetch(`${base}/api/admin/ops`, {
      headers: { 'x-admin-token': process.env.OPS_ADMIN_TOKEN },
      signal: AbortSignal.timeout(10_000),
    });
    if (!opsResponse.ok) throw new Error(`/api/admin/ops returned HTTP ${opsResponse.status}`);
    ops = await opsResponse.json();
  }

  const counters = countersFromOps(ops);
  const ledger = ops?.data?.ledger ?? null;
  const previous = dryRun && !opsFile ? null : loadState(stateFile);
  const evaluated = evaluateAlerts({
    counters,
    ledger,
    savant: ops?.data?.savant ?? null,
    searchFastPath: ops?.data?.searchFastPath ?? null,
    previous,
    now: Date.now(),
    config: { sustainedRuns: dryRun ? 1 : 2 },
  });
  const nextState = updateState({
    counters,
    providerStreak: evaluated.providerStreak,
    spendAlerted: evaluated.spendAlerted,
    savantSpendAlerted: evaluated.savantSpendAlerted,
    now: Date.now(),
  });

  if (!dryRun) {
    await writeFile(stateFile, `${JSON.stringify(nextState, null, 2)}\n`);
  }

  await sendAlerts(evaluated.alerts, dryRun);

  if (json) {
    console.log(JSON.stringify({ counters, alerts: evaluated.alerts, state: nextState }, null, 2));
  } else if (evaluated.alerts.length > 0) {
    for (const alert of evaluated.alerts) {
      console.error(`OPS_ALERT ${alert.severity} ${alert.id}: ${alert.title} — ${alert.message}`);
    }
  } else {
    console.log('OK: no ops alert conditions');
  }
  return 0;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);
if (isMain) {
  main().then(
    (code) => process.exit(code),
    (error) => {
      console.error(error instanceof Error ? error.message : error);
      process.exit(2);
    },
  );
}
