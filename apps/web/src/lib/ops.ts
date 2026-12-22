import type { ObservabilitySnapshot } from '@ilm/shared';

export type OpsJevEvents = Array<{ at: string; kind: 'busy' | 'budget_exhausted' | 'provider_error' }>;

export interface OpsJevSummary {
  callsByPriority: { key: number; anon: number };
  callsByOutcome: Record<'jev' | 'laya' | 'derived' | 'busy' | 'budget' | 'provider_error', number>;
  busyRejections: number;
  queueWaitMs: number;
  budgetExhausted: number;
  providerErrors: number;
  events: OpsJevEvents;
}

export interface OpsLedger {
  day: string;
  spentCents: number;
  limitCents: number;
  spentUsd: number;
  limitUsd: number | null;
  percent: number;
  exhausted: boolean;
  available: boolean;
  error?: string | null;
}

export interface OpsQuotas {
  day: string;
  trackedKeys: number;
  usedTotal: number;
  available: boolean;
  error?: string | null;
}

export interface OpsLicenses {
  total: number;
  active: number;
  revoked: number;
  free: number;
  available: boolean;
  error?: string | null;
}

export interface OpsSystem {
  health: unknown | null;
  ready: unknown | null;
  texts: {
    textCount: number;
    traditionCount: number;
    passageCount: number;
    bookCount: number;
    themeCount: number;
  } | null;
  error?: string | null;
}

export interface OpsProcess {
  rssBytes: number;
  heapUsedBytes: number;
  heapTotalBytes: number;
  externalBytes: number;
  uptimeSeconds: number;
}

export interface OpsSnapshot {
  generatedAt: string;
  day: string;
  process: OpsProcess | null;
  metrics: ObservabilitySnapshot | null;
  metricsError: string | null;
  jev: OpsJevSummary | null;
  jevError: string | null;
  budget: {
    spentUsd: number;
    spentCents: number;
    limitUsd: number | null;
    exhausted: boolean;
    refused: number;
  } | null;
  budgetError: string | null;
  ledger: OpsLedger;
  quotas: OpsQuotas;
  licenses: OpsLicenses;
  system: OpsSystem | null;
  systemError?: string | null;
}

export type SpendTone = 'green' | 'amber' | 'red' | 'neutral';

export function spendTone(percent: number, exhausted: boolean): SpendTone {
  if (exhausted) return 'red';
  if (percent >= 80) return 'red';
  if (percent >= 50) return 'amber';
  if (percent > 0) return 'green';
  return 'neutral';
}

export function spendLabel(percent: number, exhausted: boolean): string {
  if (exhausted) return 'Budget exhausted — serving derived';
  if (percent >= 80) return 'Over 80% of today’s cap';
  if (percent >= 50) return 'Over 50% of today’s cap';
  if (percent > 0) return 'Within today’s cap';
  return 'No spend recorded today';
}

export function healthStatus(input: {
  ledger: OpsLedger;
  jev: OpsJevSummary | null;
  budget: NonNullable<OpsSnapshot['budget']> | null;
}): string {
  if (input.ledger.exhausted) return 'Budget exhausted — serving derived';
  if (input.jev?.providerErrors) return 'Provider degraded — derived fallback active';
  if (input.jev?.busyRejections) return 'Busy rejecting some anonymous requests';
  if (input.budget?.exhausted) return 'Budget exhausted — serving derived';
  return 'Healthy';
}

export function formatUsd(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return '—';
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: value < 1 ? 4 : 2,
    maximumFractionDigits: 4,
  }).format(value);
}

export function formatNumber(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return '—';
  return new Intl.NumberFormat('en-US').format(value);
}

export function formatTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    timeZone: 'UTC',
  }).format(date);
}

export function healthManifest(ready: unknown): {
  version?: string;
  generatedAt?: string;
  stale?: boolean;
  partial?: boolean;
} | null {
  if (!ready || typeof ready !== 'object') return null;
  const data = (ready as { data?: { manifest?: Record<string, unknown> } }).data;
  const manifest = data?.manifest;
  if (!manifest || typeof manifest !== 'object') return null;
  return {
    version: typeof manifest.version === 'string' ? manifest.version : undefined,
    generatedAt: typeof manifest.generatedAt === 'string' ? manifest.generatedAt : undefined,
    stale: Boolean(manifest.stale),
    partial: Boolean(manifest.partial),
  };
}

export function textTotals(texts: unknown): OpsSystem['texts'] {
  if (!Array.isArray(texts)) return null;
  let passageCount = 0;
  let bookCount = 0;
  let themeCount = 0;
  for (const item of texts) {
    if (!item || typeof item !== 'object') continue;
    const row = item as Record<string, unknown>;
    passageCount += Number(row.passageCount ?? 0) || 0;
    bookCount += Number(row.bookCount ?? 0) || 0;
    themeCount += Number(row.themeCount ?? 0) || 0;
  }
  // /api/texts returns one row per text; the corpus is organized by tradition,
  // so the row count is the tradition count for this dashboard.
  return {
    textCount: texts.length,
    traditionCount: texts.length,
    passageCount,
    bookCount,
    themeCount,
  };
}