#!/usr/bin/env node
/**
 * Open, update, or recover a GitHub Issue for checker alerts.
 *
 * Uses the GitHub REST API with GITHUB_TOKEN and permissions: issues: write.
 * One open issue with the configured label is the dedupe key: alerts comment on
 * it, and zero alerts comment "Recovered" and close it. No webhook is involved.
 */

import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DEFAULT_LABEL = 'ops-alert';

function argValue(args, name) {
  const inline = args.find((arg) => arg.startsWith(`${name}=`));
  if (inline) return inline.slice(name.length + 1);
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : undefined;
}

export function summarizeAlerts(alerts) {
  if (!Array.isArray(alerts) || alerts.length === 0) return 'Ops alert: no alerts';
  const ids = alerts.map((alert) => alert.id).filter(Boolean);
  let summary = ids.length > 0 ? ids.join(', ') : alerts.map((alert) => alert.title).join(', ');
  summary = summary.replace(/\s+/g, ' ').trim();
  if (summary.length > 120) summary = `${summary.slice(0, 117)}...`;
  return `Ops alert: ${summary}`;
}

export function buildIssueBody({ alerts, counters, generatedAt, runUrl }) {
  const alertLines = alerts.map(
    (alert) => `- **${alert.severity}** \`${alert.id}\` — ${alert.title}\n  ${alert.message}`,
  );
  return [
    '## Ops alert',
    '',
    `Generated: ${generatedAt}`,
    runUrl ? `Run: [${runUrl}](${runUrl})` : '',
    '',
    '### Alerts',
    ...alertLines,
    '',
    '### Counters',
    '```json',
    JSON.stringify(counters ?? {}, null, 2),
    '```',
    '',
    '<details><summary>Latest payload</summary>',
    '',
    '```json',
    JSON.stringify({ alerts, counters }, null, 2),
    '```',
    '</details>',
  ]
    .filter((line) => line !== '')
    .join('\n');
}

async function api(url, token, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: {
      accept: 'application/vnd.github+json',
      authorization: `Bearer ${token}`,
      'x-github-api-version': '2022-11-28',
      ...(options.headers ?? {}),
    },
  });
  const data = response.status === 204 ? null : await response.json().catch(() => null);
  return { ok: response.ok, status: response.status, data };
}

async function ensureLabel(repo, token, apiBase, label) {
  const labelUrl = `${apiBase}/repos/${repo}/labels/${encodeURIComponent(label)}`;
  const existing = await api(labelUrl, token);
  if (existing.ok) return;
  if (existing.status !== 404) throw new Error(`Label check failed: HTTP ${existing.status}`);

  const created = await api(`${apiBase}/repos/${repo}/labels`, token, {
    method: 'POST',
    body: JSON.stringify({
      name: label,
      color: 'B60205',
      description: 'Production ops alerts',
    }),
  });
  if (!created.ok && created.status !== 422) {
    throw new Error(`Label creation failed: HTTP ${created.status}`);
  }
}

async function listOpenIssues(repo, token, apiBase, label) {
  const matches = [];
  // List open issues without the label filter and filter client-side: the
  // label-filtered list can lag briefly behind a just-created issue, which
  // would cause a duplicate instead of a comment. Page through the open list
  // so an older alert issue is still found; the newest page is first.
  for (let page = 1; page <= 10; page += 1) {
    const url = `${apiBase}/repos/${repo}/issues?state=open&per_page=100&page=${page}`;
    const response = await api(url, token);
    if (!response.ok) throw new Error(`List open issues failed: HTTP ${response.status}`);
    const issues = response.data ?? [];
    matches.push(
      ...issues.filter(
        (issue) =>
          !issue.pull_request &&
          (issue.labels ?? []).some((item) => (typeof item === 'string' ? item : item.name) === label),
      ),
    );
    if (issues.length < 100) break;
  }
  return matches;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function listOpenIssuesWithRetry(repo, token, apiBase, label, retries, delayMs) {
  let last = [];
  for (let attempt = 0; attempt < retries; attempt += 1) {
    last = await listOpenIssues(repo, token, apiBase, label);
    if (last.length > 0) return last;
    if (attempt < retries - 1) await sleep(delayMs);
  }
  return last;
}

export async function notify({
  alerts,
  counters,
  generatedAt,
  runUrl,
  repo,
  token,
  apiBase = 'https://api.github.com',
  label = DEFAULT_LABEL,
  retryEmpty = false,
}) {
  if (!repo) throw new Error('GITHUB_REPOSITORY is required');
  if (!token) throw new Error('GITHUB_TOKEN is required');
  if (!Array.isArray(alerts)) throw new Error('alerts must be an array');

  await ensureLabel(repo, token, apiBase, label);
  const open = await listOpenIssuesWithRetry(
    repo,
    token,
    apiBase,
    label,
    retryEmpty ? (alerts.length > 0 ? 20 : 10) : 1,
    750,
  );
  const age = (issue) => (issue.createdAt ? new Date(issue.createdAt).getTime() : Number.POSITIVE_INFINITY);
  const oldest = open.slice().sort((a, b) => age(a) - age(b) || a.number - b.number)[0];

  if (alerts.length > 0) {
    const body = buildIssueBody({ alerts, counters, generatedAt, runUrl });
    if (oldest) {
      const comment = await api(`${apiBase}/repos/${repo}/issues/${oldest.number}/comments`, token, {
        method: 'POST',
        body: JSON.stringify({ body }),
      });
      if (!comment.ok) throw new Error(`Comment failed: HTTP ${comment.status}`);
      return { action: 'commented', issueNumber: oldest.number };
    }

    const created = await api(`${apiBase}/repos/${repo}/issues`, token, {
      method: 'POST',
      body: JSON.stringify({
        title: summarizeAlerts(alerts),
        body,
        labels: [label],
      }),
    });
    if (!created.ok) throw new Error(`Issue creation failed: HTTP ${created.status}`);
    return { action: 'created', issueNumber: created.data.number };
  }

  if (oldest == null) return { action: 'none', issueNumbers: [] };

  const recovered = [];
  for (const issue of open.slice().sort((a, b) => age(a) - age(b) || a.number - b.number)) {
    const comment = await api(`${apiBase}/repos/${repo}/issues/${issue.number}/comments`, token, {
      method: 'POST',
      body: JSON.stringify({ body: `Recovered: no alerts at ${generatedAt}. Closing.` }),
    });
    if (!comment.ok) throw new Error(`Recovery comment failed: HTTP ${comment.status}`);
    const close = await api(`${apiBase}/repos/${repo}/issues/${issue.number}`, token, {
      method: 'PATCH',
      body: JSON.stringify({ state: 'closed' }),
    });
    if (!close.ok) throw new Error(`Issue close failed: HTTP ${close.status}`);
    recovered.push(issue.number);
  }
  return { action: 'recovered', issueNumbers: recovered };
}

async function main() {
  const args = process.argv.slice(2);
  const alertsFile = argValue(args, '--alerts-file') ?? '/tmp/ilm-live.json';
  const label = argValue(args, '--label') ?? process.env.OPS_ALERT_LABEL ?? DEFAULT_LABEL;
  const repo = argValue(args, '--repo') ?? process.env.GITHUB_REPOSITORY;
  const token = argValue(args, '--token') ?? process.env.GITHUB_TOKEN;
  const apiBase = argValue(args, '--api-base') ?? process.env.GITHUB_API_URL ?? 'https://api.github.com';
  const generatedAt = argValue(args, '--generated-at') ?? new Date().toISOString();
  const retryEmpty = args.includes('--retry-empty');
  const runUrl =
    argValue(args, '--run-url') ??
    (process.env.GITHUB_SERVER_URL && process.env.GITHUB_REPOSITORY && process.env.GITHUB_RUN_ID
      ? `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}`
      : '');

  const payload = JSON.parse(await readFile(alertsFile, 'utf8'));
  const result = await notify({
    alerts: payload.alerts ?? [],
    counters: payload.counters ?? {},
    generatedAt,
    runUrl,
    repo,
    token,
    apiBase,
    label,
    retryEmpty,
  });

  const suffix = result.issueNumbers?.length
    ? ` (#${result.issueNumbers.join(', #')})`
    : result.issueNumber ? ` #${result.issueNumber}` : '';
  console.log(`ops-alert: ${result.action}${suffix}`);
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  main().then(
    () => process.exit(0),
    (error) => {
      console.error(error instanceof Error ? error.message : error);
      process.exit(2);
    },
  );
}