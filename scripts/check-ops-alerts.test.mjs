import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import os from 'node:os';
import path from 'node:path';
import { countersFromOps, evaluateAlerts, sendAlerts } from './check-ops-alerts.mjs';

const execFileAsync = promisify(execFile);

const counters = {
  providerErrors: 0,
  budgetExhausted: 0,
  busyRejections: 0,
  calls: 0,
};

test('countersFromOps reads Jev counters and sums callsByOutcome', () => {
  assert.deepEqual(
    countersFromOps({
      data: {
        jev: {
          providerErrors: 3,
          budgetExhausted: 1,
          busyRejections: 4,
          callsByOutcome: { jev: 10, derived: 4, busy: 1 },
        },
      },
    }),
    { providerErrors: 3, budgetExhausted: 1, busyRejections: 4, calls: 15 },
  );
  assert.deepEqual(countersFromOps({}), {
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

test('sendAlerts does not use a webhook', async () => {
  const originalFetch = global.fetch;
  let calls = 0;
  global.fetch = async () => {
    calls += 1;
    return new Response('{}', { status: 200 });
  };

  try {
    await sendAlerts([{ id: 'test', severity: 'warning', title: 'Test', message: 'test' }], false);
  } finally {
    global.fetch = originalFetch;
  }

  assert.equal(calls, 0);
});

test('dry-run CLI emits expected alert payloads from fixtures', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'ilm-ops-alerts-'));
  const opsFile = path.join(dir, 'ops.json');
  const stateFile = path.join(dir, 'state.json');

  await writeFile(
    opsFile,
    JSON.stringify({
      data: {
        jev: {
          providerErrors: 1,
          budgetExhausted: 1,
          busyRejections: 1,
          callsByOutcome: { jev: 100, derived: 4 },
        },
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
  const opsFile = path.join(dir, 'ops.json');
  const stateFile = path.join(dir, 'state.json');

  await writeFile(
    opsFile,
    JSON.stringify({
      data: {
        jev: {
          providerErrors: 0,
          budgetExhausted: 0,
          busyRejections: 0,
          callsByOutcome: { jev: 0 },
        },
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

test('evaluateAlerts emits search-fast-path latency/cache rules only past sample gates', () => {
  const base = { counters, ledger: { day: '2026-12-21', percent: 0, available: true }, previous: { counters, providerStreak: 0, spendAlerted: {} }, now: Date.now() };

  const noisy = evaluateAlerts({
    ...base,
    searchFastPath: { suggest: { requests: 10, samples: 10, p95Ms: 9000, hitRatePct: 0 }, fulltextCache: { hits: 0, misses: 10, hitRatePct: 0 } },
  });
  assert.equal(noisy.alerts.filter((a) => a.id.startsWith('search-')).length, 0);

  const bad = evaluateAlerts({
    ...base,
    searchFastPath: {
      suggest: { requests: 300, samples: 300, p95Ms: 2100, hitRatePct: 2 },
      fulltextCache: { hits: 5, misses: 295, hitRatePct: 2 },
    },
  });
  const ids = bad.alerts.map((a) => a.id);
  assert.ok(ids.includes('search-suggest-latency'));
  assert.ok(ids.includes('search-suggest-cache-ineffective'));
  assert.ok(ids.includes('search-fulltext-cache-ineffective'));
});
