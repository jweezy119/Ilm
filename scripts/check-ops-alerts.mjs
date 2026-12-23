#!/usr/bin/env node
/**
 * Small scheduled ops checker for Jev ledger alerts and Savant daily-spend
 * thresholds.
 *
 * It reads Prometheus text (or a fixture with --metrics-file) and the admin-gated
 * /api/admin/ops JSON (or --ops-file), computes deltas since the previous run,
 * and sends one Slack-compatible webhook message when a rule fires. No new
 * dependencies. Secrets are environment-only:
 *
 *   OPS_METRICS_EDGE_SECRET   X-Ilm-Edge value for /metrics
 *   OPS_ADMIN_TOKEN           x-admin-token value for /api/admin/ops
 *   OPS_ALERT_WEBHOOK_URL     Slack incoming webhook URL
 *
 * Dry run:
 *   node scripts/check-ops-alerts.mjs --dry-run \
 *     --metrics-file /tmp/metrics.txt --ops-file /tmp/ops.json
 */

import { readFile, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const DEFAULT_STATE = '.ops-alerts-state.json';
const LEDGER_THRESHOLDS = [50, 80];

export function parseMetrics(text) {
  const counters = {
    providerErrors: 0,
    budgetExhausted: 0,
    busyRejections: 0,
    calls: 0,
  };

  for (const rawLine of String(text).split('\n')) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const match = line.match(/^(ilm_jev_[a-z_]+)(?:\{[^}]*\})?\s+([-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][-+]?\d+)?)$/);
    if (!match) continue;
    const name = match[1];
    const value = Number(match[2]);
    if (!Number.isFinite(value)) continue;

    if (name === 'ilm_jev_provider_errors_total') counters.providerErrors += value;
    else if (name === 'ilm_jev_budget_exhausted_total') counters.budgetExhausted += value;
    else if (name === 'ilm_jev_busy_rejections_total') counters.busyRejections += value;
    else if (name === 'ilm_jev_calls_total') counters.calls += value;
  }

  return counters;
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

export function evaluateAlerts({ counters, ledger, savant = null, previous, now, config = {} }) {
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

export async function sendAlerts(alerts, webhookUrl, dryRun = false) {
  if (alerts.length === 0) return;
  if (dryRun) {
    for (const alert of alerts)
      console.error(`OPS_ALERT_DRY_RUN ${alert.severity} ${alert.id}: ${alert.title} — ${alert.message}`);
    return;
  }
  const body = {
    text: alerts.map((alert) => `*${alert.severity.toUpperCase()}* — ${alert.title}\n${alert.message}`).join('\n\n'),
  };
  if (!webhookUrl) {
    for (const alert of alerts)
      console.error(`OPS_ALERT ${alert.severity} ${alert.id}: ${alert.title} — ${alert.message}`);
    return;
  }
  const response = await fetch(webhookUrl, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(5_000),
  });
  if (!response.ok) throw new Error(`Alert webhook returned HTTP ${response.status}`);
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
  const webhookUrl = process.env.OPS_ALERT_WEBHOOK_URL;

  if (args.includes('--help') || args.includes('-h')) {
    console.log(`Usage: node scripts/check-ops-alerts.mjs [--dry-run] [--json] [--metrics-file F] [--ops-file F] [--state-file F]

Environment:
  OPS_METRICS_EDGE_SECRET   X-Ilm-Edge header value for /metrics
  OPS_ADMIN_TOKEN           x-admin-token value for /api/admin/ops
  OPS_ALERT_WEBHOOK_URL     Slack incoming webhook URL
  OPS_STATE_FILE            previous-counter state path (default ${DEFAULT_STATE})
`);
    return 0;
  }

  let metricsText;
  let ops;
  if (metricsFile && opsFile) {
    metricsText = await readFile(metricsFile, 'utf8');
    ops = JSON.parse(await readFile(opsFile, 'utf8'));
  } else {
    const base = (process.env.OPS_API_BASE_URL ?? 'https://ilm-api.fly.dev').replace(/\/$/, '');
    const headers = {};
    if (process.env.OPS_METRICS_EDGE_SECRET) headers['x-ilm-edge'] = process.env.OPS_METRICS_EDGE_SECRET;
    if (process.env.OPS_ADMIN_TOKEN) headers['x-admin-token'] = process.env.OPS_ADMIN_TOKEN;
    const isInternal = /\.internal(?::|\/|$)/.test(base) || /^https?:\/\/(localhost|127\.0\.0\.1)(?::|\/|$)/.test(base);
    const missingEdge = !isInternal && !process.env.OPS_METRICS_EDGE_SECRET;
    const missingAdmin = !process.env.OPS_ADMIN_TOKEN;
    if (missingEdge || missingAdmin) {
      console.error(
        missingEdge
          ? 'Set OPS_METRICS_EDGE_SECRET for the public /metrics endpoint (or use an internal base URL).'
          : 'Set OPS_ADMIN_TOKEN for /api/admin/ops (or use --ops-file).',
      );
      return 2;
    }
    const metricsResponse = await fetch(`${base}/metrics`, {
      headers,
      signal: AbortSignal.timeout(10_000),
    });
    if (!metricsResponse.ok) throw new Error(`/metrics returned HTTP ${metricsResponse.status}`);
    metricsText = await metricsResponse.text();
    const opsResponse = await fetch(`${base}/api/admin/ops`, { headers, signal: AbortSignal.timeout(10_000) });
    if (!opsResponse.ok) throw new Error(`/api/admin/ops returned HTTP ${opsResponse.status}`);
    ops = await opsResponse.json();
  }

  const counters = parseMetrics(metricsText);
  const ledger = ops?.data?.ledger ?? null;
  const previous = dryRun && !metricsFile ? null : loadState(stateFile);
  const evaluated = evaluateAlerts({
    counters,
    ledger,
    savant: ops?.data?.savant ?? null,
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

  await sendAlerts(evaluated.alerts, webhookUrl, dryRun);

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
