import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import os from 'node:os';
import path from 'node:path';
import { evaluateAlerts, parseMetrics, sendAlerts } from './check-ops-alerts.mjs';

const execFileAsync = promisify(execFile);

const counters = {
  providerErrors: 0,
  budgetExhausted: 0,
  busyRejections: 0,
  calls: 0,
};

test('parseMetrics handles all four counters and missing/zero values', () => {
  const parsed = parseMetrics(`
# HELP ilm_jev_provider_errors_total Errors
ilm_jev_provider_errors_total 3
ilm_jev_budget_exhausted_total 1
ilm_jev_busy_rejections_total 4
ilm_jev_calls_total{outcome="jev"} 10
ilm_jev_calls_total{outcome="derived"} 4
`);
  assert.deepEqual(parsed, {
    providerErrors: 3,
    budgetExhausted: 1,
    busyRejections: 4,
    calls: 14,
  });

  assert.deepEqual(parseMetrics('# nothing here\n'), {
    providerErrors: 0,
    budgetExhausted: 0,
    busyRejections: 0,
    calls: 0,
  });
});

test('evaluateAlerts emits provider, budget, busy, and 50/80 spend rules', () => {
  const previous = {
    counters,
    providerStreak: 1,
    spendAlerted: {},
  };
  const result = evaluateAlerts({
    counters: {
      providerErrors: 1,
      budgetExhausted: 1,
      busyRejections: 1,
      calls: 100,
    },
    ledger: {
      day: '2026-12-21',
      spentUsd: 1.6,
      limitUsd: 2,
      percent: 80,
      exhausted: false,
      available: true,
    },
    previous,
    now: Date.parse('2026-12-21T18:00:00.000Z'),
    config: { sustainedRuns: 1 },
  });

  const ids = result.alerts.map((alert) => alert.id);
  assert.ok(ids.includes('jev-provider-degraded'));
  assert.ok(ids.includes('jev-budget-exhausted'));
  assert.ok(ids.includes('jev-busy-saturation'));
  assert.ok(ids.includes('jev-spend-80'));
  assert.ok(ids.includes('jev-spend-50'));
  assert.equal(result.providerStreak, 2);
  assert.deepEqual(result.spendAlerted['2026-12-21'], ['50', '80']);
});

test('evaluateAlerts emits a 50% spend alert only once per day', () => {
  const ledger = {
    day: '2026-12-21',
    spentUsd: 1,
    limitUsd: 2,
    percent: 50,
    exhausted: false,
    available: true,
  };
  const first = evaluateAlerts({
    counters,
    ledger,
    previous: { counters, providerStreak: 0, spendAlerted: {} },
    now: Date.parse('2026-12-21T18:00:00.000Z'),
  });
  assert.ok(first.alerts.some((alert) => alert.id === 'jev-spend-50'));

  const second = evaluateAlerts({
    counters,
    ledger,
    previous: { counters, providerStreak: 0, spendAlerted: first.spendAlerted },
    now: Date.parse('2026-12-21T18:05:00.000Z'),
  });
  assert.ok(!second.alerts.some((alert) => alert.id === 'jev-spend-50'));
});

test('evaluateAlerts emits Savant 50/80 spend alerts and dedupes per day', () => {
  const savant = {
    available: true,
    budget: { capUsd: 1, spentUsd: 0.8 },
    today: { costUsd: 0.8 },
  };
  const base = { counters, providerStreak: 0, spendAlerted: {}, savantSpendAlerted: {} };
  const first = evaluateAlerts({
    counters,
    ledger: null,
    savant,
    previous: base,
    now: Date.parse('2026-12-21T18:00:00.000Z'),
  });
  assert.ok(
    first.alerts.map((alert) => alert.id).includes('savant-spend-50'),
  );
  assert.ok(first.alerts.map((alert) => alert.id).includes('savant-spend-80'));
  assert.deepEqual(first.savantSpendAlerted['2026-12-21'], ['50', '80']);

  const second = evaluateAlerts({
    counters,
    ledger: null,
    savant,
    previous: { ...base, ...first },
    now: Date.parse('2026-12-21T18:05:00.000Z'),
  });
  assert.ok(!second.alerts.some((alert) => alert.id === 'savant-spend-50'));
  assert.ok(!second.alerts.some((alert) => alert.id === 'savant-spend-80'));
});

test('dry-run never posts to the webhook', async () => {
  const originalFetch = global.fetch;
  let calls = 0;
  global.fetch = async () => {
    calls += 1;
    return new Response('{}', { status: 200 });
  };

  try {
    await sendAlerts(
      [{ id: 'test', severity: 'warning', title: 'Test', message: 'test' }],
      'https://hooks.example.com/test',
      true,
    );
  } finally {
    global.fetch = originalFetch;
  }

  assert.equal(calls, 0);
});

test('dry-run CLI emits expected alert payloads from fixtures', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'ilm-ops-alerts-'));
  const metricsFile = path.join(dir, 'metrics.txt');
  const opsFile = path.join(dir, 'ops.json');
  const stateFile = path.join(dir, 'state.json');

  await writeFile(
    metricsFile,
    [
      'ilm_jev_provider_errors_total 1',
      'ilm_jev_budget_exhausted_total 1',
      'ilm_jev_busy_rejections_total 1',
      'ilm_jev_calls_total 100',
      '',
    ].join('\n'),
  );
  await writeFile(
    opsFile,
    JSON.stringify({
      data: {
        ledger: {
          day: '2026-12-21',
          spentUsd: 1.6,
          limitUsd: 2,
          percent: 80,
          exhausted: false,
          available: true,
        },
      },
    }),
  );
  await writeFile(
    stateFile,
    JSON.stringify({
      version: 1,
      lastRun: null,
      counters,
      providerStreak: 1,
      spendAlerted: {},
    }),
  );

  const { stdout } = await execFileAsync(
    process.execPath,
    [
      path.join('scripts', 'check-ops-alerts.mjs'),
      '--dry-run',
      '--json',
      `--metrics-file=${metricsFile}`,
      `--ops-file=${opsFile}`,
      `--state-file=${stateFile}`,
    ],
    { cwd: process.cwd() },
  );

  const payload = JSON.parse(stdout);
  const ids = payload.alerts.map((alert) => alert.id);
  assert.ok(ids.includes('jev-provider-degraded'));
  assert.ok(ids.includes('jev-budget-exhausted'));
  assert.ok(ids.includes('jev-busy-saturation'));
  assert.ok(ids.includes('jev-spend-80'));
  assert.ok(payload.alerts.every((alert) => alert.title && alert.message));
});

test('dry-run CLI emits Savant 85% alerts from fixtures', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'ilm-ops-alerts-savant-'));
  const metricsFile = path.join(dir, 'metrics.txt');
  const opsFile = path.join(dir, 'ops.json');
  const stateFile = path.join(dir, 'state.json');

  await writeFile(metricsFile, 'ilm_jev_calls_total 0\n');
  await writeFile(
    opsFile,
    JSON.stringify({
      data: {
        ledger: {
          day: '2026-12-21',
          spentUsd: 0,
          limitUsd: 2,
          percent: 0,
          exhausted: false,
          available: true,
        },
        savant: {
          available: true,
          budget: { capUsd: 1, spentUsd: 0.85 },
          today: { costUsd: 0.85 },
        },
      },
    }),
  );

  const { stdout } = await execFileAsync(
    process.execPath,
    [
      path.join('scripts', 'check-ops-alerts.mjs'),
      '--dry-run',
      '--json',
      `--metrics-file=${metricsFile}`,
      `--ops-file=${opsFile}`,
      `--state-file=${stateFile}`,
    ],
    { cwd: process.cwd() },
  );

  const payload = JSON.parse(stdout);
  const ids = payload.alerts.map((alert) => alert.id);
  assert.ok(ids.includes('savant-spend-50'));
  assert.ok(ids.includes('savant-spend-80'));
  assert.deepEqual(payload.state.savantSpendAlerted['2026-12-21'], ['50', '80']);
});
