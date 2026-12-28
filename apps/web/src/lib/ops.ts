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
  manifest: unknown | null;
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
  memoryLimitMb?: number | null;
}

export interface OpsSavantToday {
  day: string;
  calls: number;
  savantCalls: number;
  derivedCalls: number;
  cachedCalls: number;
  inputTokens: number;
  cachedInputTokens: number;
  outputTokens: number;
  passagesRead: number;
  findingsCount: number;
  costUsd: number;
  latencyMsSum: number;
  prefixCacheWarning?: boolean;
}

export interface OpsSavant {
  configured: boolean;
  budget: {
    capUsd: number | null;
    spentUsd: number;
    processSpentUsd: number;
    processLimitUsd: number | null;
    exhausted: boolean;
    refused: number;
  };
  today: OpsSavantToday | null;
  outcomes: Record<'success' | 'derived' | 'budget' | 'rate_limit' | 'error', number>;
  events: Array<{
    at: string;
    scope: string;
    outcome: 'success' | 'derived' | 'budget' | 'rate_limit' | 'error';
    detail: string | null;
  }>;
  byScope: unknown[];
  available: boolean;
  error?: string | null;
}

export interface OpsLaya {
  enabled: boolean;
  allowed: boolean;
  configured: boolean;
  mode: 'sidecar' | 'in-process' | 'disabled';
  circuit: 'closed' | 'open';
  consecutiveFailures: number;
  inFlight: number;
  cache: { size: number; hits: number; misses: number; hitRate: number };
  reason: string;
  disabledReason: string | null;
  guardFlags: { ALLOW_LAYA: string | null; LOCAL_JUDGE_ENABLED: string | null };
  sidecarConfigured: boolean;
  costPerCallConfigured: boolean;
  callsByOutcome: Record<'success' | 'error' | 'cache_hit', number>;
  costUsd: number;
  calls: number;
  success: number;
  errors: number;
  cacheHits: number;
  latencyMsSum: number;
  latencyP50Ms?: number;
  latencyP95Ms?: number;
  latencySamples?: number;
  daily: {
    day: string;
    calls: number;
    success: number;
    error: number;
    cacheHit: number;
    costUsd: number;
    latencyMsSum: number;
  } | null;
  available: boolean;
  error: string | null;
}

export interface OpsEvent {
  at: string;
  provider: 'jev' | 'savant';
  kind: string;
  detail: string | null;
}

export interface OpsCostByFeature {
  feature: string;
  callsToday: number;
  calls7d: number;
  costTodayUsd: number;
  cost7dUsd: number;
  tokens: number;
  savantReads: number;
  savantCostUsd: number;
  layaCalls: number;
  layaCostUsd: number;
  jevPctOfCap: number;
  derivedShare: number;
}

export interface OpsUsageByFeature {
  feature: string;
  countsToday: number;
  counts7d: number;
  costTodayUsd: number;
  cost7dUsd: number;
  tokens: number;
  savantReads: number;
  savantCostUsd: number;
  layaCalls: number;
  layaCostUsd: number;
  topTexts: Array<Record<string, number>>;
  topTraditions: Array<Record<string, number>>;
  topScopes: Array<Record<string, number>>;
  literalVsSemantic: Record<string, number>;
  jevVsDerived: { jev: number; derived: number };
  cacheHitPct: number;
  derivedShare: number;
  jevPctOfCap: number;
}

export interface OpsEfficiency {
  jevSpendUsd: number;
  jevCapUsd: number | null;
  jevPctOfCap: number;
  savantSpendUsd: number;
  savantCapUsd: number | null;
  savantPctOfCap: number;
  combinedSpendUsd: number;
  savantPrefixCacheHitPct: number;
  savantCostPerReadUsd: number;
  savantAvgLatencyMs: number;
  jevDerivedShare: number;
  busy429ByRoute: Array<{ route: string; hits: number }>;
  projectedDailySpendUsd: number;
  apiRssMb: number;
  apiHeapUsedMb: number;
  memoryLimitMb: number | null;
}

export interface OpsJudgeRoutingFeature {
  feature: string;
  calls: number;
  jev: number;
  laya: number;
  derived: number;
  busy: number;
  budget: number;
  provider_error: number;
  questions: number;
  latencyMsSum: number;
  escalations: number;
  escalationsLowConfidence: number;
  escalationsHighRigor: number;
  questionsEscalated: number;
  questionsSaved: number;
  candidateCount: number | null;
  questionCount: number | null;
  prunedQuestions: number | null;
}

export interface OpsJudgeRouting {
  generatedAt: string;
  totals: {
    calls: number;
    jev: number;
    laya: number;
    derived: number;
    busy: number;
    budget: number;
    provider_error: number;
    questions: number;
    latencyMsSum: number;
    escalations: number;
    escalationsLowConfidence: number;
    escalationsHighRigor: number;
    questionsEscalated: number;
    questionsSaved: number;
    escalationRate: number;
  };
  byFeature: OpsJudgeRoutingFeature[];
  escalations: {
    total: number;
    lowConfidence: number;
    highRigor: number;
    questionsEscalated: number;
    questionsSaved: number;
  };
  recent: Array<{ feature: string; source: string; questions: number; latencyMs: number }>;
}

export interface OpsUsageLedgerError {
  at: string;
  code: string;
  message: string;
  feature: string;
  outcome: string;
  inputTokens: number;
  outputTokens: number;
  costCents: number;
  latencyMsSum: number;
  requestedInputTokens: number;
  requestedOutputTokens: number;
  requestedCostCents: number;
  requestedLatencyMsSum: number;
}

export interface OpsUsageLedger {
  failures: number;
  lastError: OpsUsageLedgerError | null;
}

export interface OpsSnapshot {
  generatedAt: string;
  day: string;
  process: OpsProcess | null;
  metrics: ObservabilitySnapshot | null;
  metricsError: string | null;
  jev: OpsJevSummary | null;
  jevError: string | null;
  savant: OpsSavant | null;
  savantError: string | null;
  costByFeature: OpsCostByFeature[];
  usageByFeature: OpsUsageByFeature[];
  efficiency: OpsEfficiency | null;
  laya: OpsLaya | null;
  judgeRouting: OpsJudgeRouting | null;
  judgeTelemetry: Array<{ id: string; label: string; telemetry?: unknown }> | null;
  layaError: string | null;
  events: OpsEvent[];
  budget: {
    spentUsd: number;
    spentCents: number;
    limitUsd: number | null;
    exhausted: boolean;
    refused: number;
  } | null;
  budgetError: string | null;
  ledger: OpsLedger;
  usageLedger: OpsUsageLedger | null;
  quotas: OpsQuotas;
  licenses: OpsLicenses;
  system: OpsSystem | null;
  systemError?: string | null;
  /** Search fast-path counters (counts/timings only, no queries). */
  searchFastPath?: OpsSearchFastPath | null;
}

export interface OpsSearchFastPath {
  suggest: { requests: number; cacheHits: number; cacheMisses: number; hitRatePct: number; p50Ms: number; p95Ms: number; samples: number };
  fulltextCache: { hits: number; misses: number; hitRatePct: number };
  judgeCacheHits: number;
  jevCallsAvoided: number;
  staticExpansionUsed: number;
  manifestFingerprint?: string;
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
  savant?: OpsSavant | null;
}): string {
  if (input.ledger.exhausted) return 'Budget exhausted — serving derived';
  if (input.savant?.budget.exhausted) return 'Savant cap reached — deep reads fall back';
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

export function healthManifest(ready: unknown): ReturnType<typeof normalizeManifest> {
  if (!ready || typeof ready !== 'object') return null;
  const data = (ready as { data?: { manifest?: unknown } }).data;
  return normalizeManifest(data?.manifest);
}

function normalizeManifest(value: unknown): {
  version?: string;
  generatedAt?: string;
  fingerprint?: string;
  stale?: boolean;
  partial?: boolean;
} | null {
  if (!value || typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;
  if (!('version' in record) && !('generatedAt' in record) && !('fingerprint' in record) && !('stale' in record) && !('partial' in record)) {
    return null;
  }

  const version =
    typeof record.version === 'string'
      ? record.version
      : typeof record.version === 'number' && Number.isFinite(record.version)
        ? String(record.version)
        : undefined;
  const fingerprint =
    typeof record.fingerprint === 'string' && record.fingerprint.length > 0
      ? record.fingerprint.slice(0, 64)
      : undefined;

  let generatedAt: string | undefined;
  if (typeof record.generatedAt === 'string') {
    generatedAt = record.generatedAt;
  } else if (typeof record.generatedAt === 'number' && Number.isFinite(record.generatedAt)) {
    const date = new Date(record.generatedAt);
    if (!Number.isNaN(date.getTime())) generatedAt = date.toISOString();
  }

  return {
    version,
    fingerprint,
    generatedAt,
    stale: Boolean(record.stale),
    partial: Boolean(record.partial),
  };
}

export function manifestInfo(value: unknown): {
  version?: string;
  generatedAt?: string;
  fingerprint?: string;
  stale?: boolean;
  partial?: boolean;
} | null {
  return normalizeManifest(value);
}

export function manifestLabel(manifest: ReturnType<typeof manifestInfo>): string {
  if (!manifest) return 'not available';
  const time = manifest.generatedAt ? formatTime(manifest.generatedAt) : 'unknown';
  if (manifest.fingerprint) return `manifest ${manifest.fingerprint.slice(0, 8)} · ${time}`;
  return `v${manifest.version ?? 'unknown'} · ${time}`;
}

export function corpusLabel(totals: OpsSystem['texts']): string {
  if (!totals) return 'Not available';
  return `${formatNumber(totals.textCount)} texts · ${formatNumber(totals.traditionCount)} traditions · ${formatNumber(totals.passageCount)} passages · ${formatNumber(totals.bookCount)} books · ${formatNumber(totals.themeCount)} themes`;
}

export function memoryLimitLabel(memoryLimitMb: number | null | undefined): string {
  return memoryLimitMb != null && Number.isFinite(memoryLimitMb)
    ? `${formatNumber(memoryLimitMb)} MB`
    : 'optional (Fly)';
}

export function layaStatusLabel(laya: OpsLaya | null): string {
  if (!laya) return 'Laya status unavailable';
  if (!laya.enabled) {
    const reason = laya.disabledReason ?? 'Disabled by guard';
    const flags = `ALLOW_LAYA=${laya.guardFlags.ALLOW_LAYA ?? 'unset'} · LOCAL_JUDGE_ENABLED=${laya.guardFlags.LOCAL_JUDGE_ENABLED ?? 'unset'}`;
    return `Disabled — ${reason} (${flags})`;
  }
  const calls = laya.callsByOutcome.success + laya.callsByOutcome.error + laya.callsByOutcome.cache_hit;
  return `Enabled — ${formatNumber(calls)} calls since process start`;
}

export function textTotals(texts: unknown, traditionsCount?: number | null): OpsSystem['texts'] {
  if (!Array.isArray(texts)) return null;
  let passageCount = 0;
  let bookCount = 0;
  let themeCount = 0;
  const traditionIds = new Set<string>();
  for (const item of texts) {
    if (!item || typeof item !== 'object') continue;
    const row = item as Record<string, unknown>;
    passageCount += Number(row.passageCount ?? 0) || 0;
    bookCount += Number(row.bookCount ?? 0) || 0;
    themeCount += Number(row.themeCount ?? 0) || 0;
    if (typeof row.traditionId === 'string' && row.traditionId) traditionIds.add(row.traditionId);
  }
  // /api/texts returns one row per text and a separate traditionsCount. The
  // row count is the text count; traditions are the distinct traditionIds (or
  // the aggregate supplied by the API). Never collapse the two into one number.
  const count =
    Number.isFinite(Number(traditionsCount)) && Number(traditionsCount) > 0
      ? Number(traditionsCount)
      : traditionIds.size;
  return {
    textCount: texts.length,
    traditionCount: count,
    passageCount,
    bookCount,
    themeCount,
  };
}

const OPS_ALLOWED_FIELDS = [
  'generatedAt',
  'day',
  'process',
  'metrics',
  'metricsError',
  'jev',
  'jevError',
  'savant',
  'savantError',
  'costByFeature',
  'usageByFeature',
  'efficiency',
  'laya',
  'judgeRouting',
  'judgeTelemetry',
  'layaError',
  'events',
  'budget',
  'budgetError',
  'ledger',
  'usageLedger',
  'quotas',
  'licenses',
  'system',
  'systemError',
  'searchFastPath',
] as const;

const OPS_PII_KEY = /^(api[_-]?key|token|secret|password|authorization|query|^q$|prompt|email|ip(?:v4|6)?|userId|user_id|passageText|claimText|text)$/i;

/** Redact PII-shaped keys before an operational payload reaches the browser. */
export function stripPiiDeep(value: unknown, depth = 0): unknown {
  if (value == null || depth > 12) return value;
  if (Array.isArray(value)) return value.map((item) => stripPiiDeep(item, depth + 1));
  if (typeof value !== 'object') return value;
  const out: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    out[key] = OPS_PII_KEY.test(key) ? '[redacted]' : stripPiiDeep(entry, depth + 1);
  }
  return out;
}

/**
 * The only top-level fields the /ops browser is allowed to see. Unknown keys
 * are dropped, then any PII-shaped key is redacted. judgeRouting and
 * judgeTelemetry are deliberately included; their contents are counts/timings.
 */
export function allowOpsFields(payload: Record<string, unknown>): Record<string, unknown> {
  const allowed: Record<string, unknown> = {};
  for (const key of OPS_ALLOWED_FIELDS) {
    if (key in payload) allowed[key] = payload[key];
  }
  return stripPiiDeep(allowed) as Record<string, unknown>;
}
