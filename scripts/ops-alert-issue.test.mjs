import assert from 'node:assert/strict';
import test from 'node:test';

import { buildIssueBody, notify, summarizeAlerts } from './ops-alert-issue.mjs';

function json(status, body) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
    text: async () => JSON.stringify(body),
  };
}

function mockFetch(handler) {
  const original = global.fetch;
  const calls = [];
  global.fetch = async (url, options = {}) => {
    const entry = { url: String(url), options };
    calls.push(entry);
    return handler(entry);
  };
  return {
    calls,
    restore() {
      global.fetch = original;
    },
  };
}

const alerts = [
  {
    id: 'savant-spend-80',
    severity: 'critical',
    title: 'Savant spend crossed 80%',
    message: '$0.81 of $1.00 used today.',
  },
];

test('summarizeAlerts makes a short unique title', () => {
  assert.equal(summarizeAlerts(alerts), 'Ops alert: savant-spend-80');
  assert.equal(summarizeAlerts([]), 'Ops alert: no alerts');
});

test('buildIssueBody includes timestamp, alerts, counters, and payload', () => {
  const body = buildIssueBody({
    alerts,
    counters: { jev: { providerErrors: 1 }, savant: { today: { costUsd: 0.81 } } },
    generatedAt: '2026-12-23T12:00:00Z',
    runUrl: 'https://github.com/o/r/actions/runs/123',
  });
  assert.match(body, /Generated: 2026-12-23T12:00:00Z/);
  assert.match(body, /actions\/runs\/123/);
  assert.match(body, /Savant spend crossed 80%/);
  assert.match(body, /"providerErrors": 1/);
  assert.match(body, /Latest payload/);
});

test('notify creates one issue when none is open', async (t) => {
  const mock = mockFetch((entry) => {
    if (entry.url.endsWith('/labels/ops-alert')) return json(200, { name: 'ops-alert' });
    if (entry.url.includes('/issues?')) return json(200, []);
    if (entry.url.endsWith('/issues') && entry.options.method === 'POST') {
      return json(201, { number: 42, title: 'Ops alert: savant-spend-80' });
    }
    return json(404, { message: 'unexpected' });
  });
  t.after(() => mock.restore());

  const result = await notify({
    alerts,
    counters: { savant: { today: { costUsd: 0.81 } } },
    generatedAt: '2026-12-23T12:00:00Z',
    runUrl: 'https://github.com/o/r/actions/runs/123',
    repo: 'owner/repo',
    token: 'dummy',
    apiBase: 'https://api.test',
    label: 'ops-alert',
  });

  assert.deepEqual(result, { action: 'created', issueNumber: 42 });
  const creates = mock.calls.filter(
    (entry) => entry.options.method === 'POST' && entry.url.endsWith('/issues'),
  );
  assert.equal(creates.length, 1);
  assert.match(creates[0].options.body, /Ops alert: savant-spend-80/);
});

test('notify comments on the oldest open issue instead of duplicating', async (t) => {
  const mock = mockFetch((entry) => {
    if (entry.url.endsWith('/labels/ops-alert')) return json(200, { name: 'ops-alert' });
    if (entry.url.includes('/issues?')) {
      return json(200, [
        { number: 9, title: 'Ops alert: old', createdAt: '2026-01-01T00:00:00Z', labels: [{ name: 'ops-alert' }] },
        { number: 8, title: 'Ops alert: newer', createdAt: '2026-02-01T00:00:00Z', labels: ['ops-alert'] },
      ]);
    }
    if (entry.url.includes('/comments')) return json(201, { id: 1 });
    return json(404, { message: 'unexpected' });
  });
  t.after(() => mock.restore());

  const result = await notify({
    alerts,
    counters: {},
    generatedAt: '2026-12-23T12:00:00Z',
    repo: 'owner/repo',
    token: 'dummy',
    apiBase: 'https://api.test',
    label: 'ops-alert',
  });

  assert.deepEqual(result, { action: 'commented', issueNumber: 9 });
  assert.equal(mock.calls.filter((entry) => entry.options.method === 'POST' && entry.url.endsWith('/issues')).length, 0);
});

test('notify picks the lowest-numbered issue when createdAt is absent', async (t) => {
  const mock = mockFetch((entry) => {
    if (entry.url.endsWith('/labels/ops-alert')) return json(200, { name: 'ops-alert' });
    if (entry.url.includes('/issues?')) {
      return json(200, [
        { number: 22, title: 'Ops alert: newer', labels: ['ops-alert'] },
        { number: 21, title: 'Ops alert: older', labels: ['ops-alert'] },
      ]);
    }
    if (entry.url.includes('/comments')) return json(201, { id: 1 });
    return json(404, { message: 'unexpected' });
  });
  t.after(() => mock.restore());

  const result = await notify({
    alerts,
    counters: {},
    generatedAt: '2026-12-23T12:00:00Z',
    repo: 'owner/repo',
    token: 'dummy',
    apiBase: 'https://api.test',
    label: 'ops-alert',
  });

  assert.deepEqual(result, { action: 'commented', issueNumber: 21 });
});

test('notify retries an empty issue list when retryEmpty is set', async (t) => {
  let listCalls = 0;
  const mock = mockFetch((entry) => {
    if (entry.url.endsWith('/labels/ops-alert')) return json(200, { name: 'ops-alert' });
    if (entry.url.includes('/issues?')) {
      listCalls += 1;
      return listCalls === 1 ? json(200, []) : json(200, [{ number: 21, title: 'Ops alert: old', labels: ['ops-alert'] }]);
    }
    if (entry.url.includes('/comments')) return json(201, { id: 1 });
    return json(404, { message: 'unexpected' });
  });
  t.after(() => mock.restore());

  const result = await notify({
    alerts,
    counters: {},
    generatedAt: '2026-12-23T12:00:00Z',
    repo: 'owner/repo',
    token: 'dummy',
    apiBase: 'https://api.test',
    label: 'ops-alert',
    retryEmpty: true,
  });

  assert.deepEqual(result, { action: 'commented', issueNumber: 21 });
  assert.equal(listCalls, 2);
});

test('notify retries a transiently empty issue list before creating a duplicate', async (t) => {
  let listCalls = 0;
  const mock = mockFetch((entry) => {
    if (entry.url.endsWith('/labels/ops-alert')) return json(200, { name: 'ops-alert' });
    if (entry.url.includes('/issues?')) {
      listCalls += 1;
      return listCalls <= 5 ? json(200, []) : json(200, [{ number: 21, title: 'Ops alert: old', labels: ['ops-alert'] }]);
    }
    if (entry.url.includes('/comments')) return json(201, { id: 1 });
    return json(404, { message: 'unexpected' });
  });
  t.after(() => mock.restore());

  const result = await notify({
    alerts,
    counters: {},
    generatedAt: '2026-12-23T12:00:00Z',
    repo: 'owner/repo',
    token: 'dummy',
    apiBase: 'https://api.test',
    label: 'ops-alert',
    retryEmpty: true,
  });

  assert.deepEqual(result, { action: 'commented', issueNumber: 21 });
  assert.equal(listCalls, 6);
  assert.equal(
    mock.calls.filter((entry) => entry.options.method === 'POST' && entry.url.endsWith('/issues')).length,
    0,
  );
});

test('notify comments and closes every open issue when alerts clear', async (t) => {
  const mock = mockFetch((entry) => {
    if (entry.url.endsWith('/labels/ops-alert')) return json(200, { name: 'ops-alert' });
    if (entry.url.includes('/issues?')) {
      return json(200, [
        { number: 7, title: 'Ops alert: old', createdAt: '2026-01-01T00:00:00Z', labels: ['ops-alert'] },
        { number: 8, title: 'Ops alert: newer', createdAt: '2026-02-01T00:00:00Z', labels: ['ops-alert'] },
      ]);
    }
    if (entry.url.includes('/comments')) return json(201, { id: 1 });
    if (entry.options.method === 'PATCH') return json(200, { number: 7, state: 'closed' });
    return json(404, { message: 'unexpected' });
  });
  t.after(() => mock.restore());

  const result = await notify({
    alerts: [],
    counters: {},
    generatedAt: '2026-12-23T12:00:00Z',
    repo: 'owner/repo',
    token: 'dummy',
    apiBase: 'https://api.test',
    label: 'ops-alert',
  });

  assert.deepEqual(result, { action: 'recovered', issueNumbers: [7, 8] });
  assert.equal(mock.calls.filter((entry) => entry.options.method === 'PATCH').length, 2);
});

test('notify creates the label when missing', async (t) => {
  const mock = mockFetch((entry) => {
    if (entry.url.endsWith('/labels/ops-alert')) return json(404, { message: 'Not Found' });
    if (entry.url.endsWith('/labels') && entry.options.method === 'POST') {
      return json(201, { name: 'ops-alert' });
    }
    if (entry.url.includes('/issues?')) return json(200, []);
    if (entry.url.endsWith('/issues') && entry.options.method === 'POST') return json(201, { number: 43 });
    return json(404, { message: 'unexpected' });
  });
  t.after(() => mock.restore());

  const result = await notify({
    alerts,
    counters: {},
    generatedAt: '2026-12-23T12:00:00Z',
    repo: 'owner/repo',
    token: 'dummy',
    apiBase: 'https://api.test',
    label: 'ops-alert',
  });

  assert.deepEqual(result, { action: 'created', issueNumber: 43 });
  assert.ok(mock.calls.some((entry) => entry.url.endsWith('/labels') && entry.options.method === 'POST'));
});