/**
 * Zero-RAG Whole-Canon Research (Powered by SubQ Savant)
 *
 * Loads entire sacred canons verbatim into SubQ Savant's ultra-long context
 * window as a stable, prefix-cached system prompt (zero chunking, zero RAG
 * blind spots) and returns strictly zero-prose structured JSON:
 *   - closed-set verdict (addressed | partial | unaddressed)
 *   - verified passageKey findings (every key checked against Postgres)
 *   - closed-set rhetorical role tags + confidence + verbatim text
 *   - per-book/corpus distribution + exact token/cache/cost telemetry
 *
 * Always degrades cleanly to deterministic ranked search (`source: 'derived'`)
 * if SUBQ_API_KEY is unset, the dollar budget is reached, or Savant fails.
 */

import { SavantEvidenceRoleSchema, type SavantDeepReadResult, type SavantDistributionBucket, type SavantEvidenceRole, type SavantFinding, type SavantScopeId, type SavantScopeInfo, type TextId } from '@ilm/shared';
import { TEXT_TRADITION_ID } from '@ilm/shared/constants';
import { prisma } from '../lib/db';
import { LruCache } from '../lib/corpus-cache';
import { passageWebUrl } from './mcp/tools';
import { estimateSavantCostUsd, getSavantClient, type SavantClient } from './savant';
import { consumeSavantQuota, getSavantQuota, SavantQuotaError, type SavantSubject } from './savant-quota';
import { recordSavantUsageEvent, type SavantUsageEventInput } from './savant-ledger';
import { recordProductUsage } from './usage-ledger';
import { recordSavantOutcome, type SavantOutcome } from './observability';
import { searchPassages } from './search';

const GOSPEL_BOOKS = ['Matthew', 'Mark', 'Luke', 'John'];

export const SAVANT_SCOPES: readonly SavantScopeInfo[] = [
  {
    id: 'eastern-enoch',
    label: '4 Complete Canons (Eastern + 1 Enoch)',
    description: 'Entire Bhagavad Gita, Dhammapada, Tao Te Ching, and 1 Enoch read together in one pass.',
    approxPassages: 2200,
    approxTokens: 85_000,
    textIds: ['gita', 'dhammapada', 'tao', 'enoch'],
  },
  {
    id: 'gospels',
    label: 'All 4 Gospels (Complete)',
    description: 'Matthew, Mark, Luke, and John verbatim from chapter 1 to the final verse.',
    approxPassages: 3779,
    approxTokens: 115_000,
    textIds: ['nt'],
  },
  {
    id: 'quran',
    label: 'Entire Quran (114 Surahs)',
    description: 'All 6,236 ayahs verbatim in a single long-context pass.',
    approxPassages: 6236,
    approxTokens: 190_000,
    textIds: ['quran'],
  },
  {
    id: 'torah',
    label: 'Entire Torah (5 Books)',
    description: 'Genesis, Exodus, Leviticus, Numbers, and Deuteronomy verbatim.',
    approxPassages: 5850,
    approxTokens: 210_000,
    textIds: ['torah'],
  },
  {
    id: 'nt',
    label: 'Entire New Testament (27 Books)',
    description: 'All 27 books from Matthew through Revelation in one pass.',
    approxPassages: 7957,
    approxTokens: 240_000,
    textIds: ['nt'],
  },
  {
    id: 'all-compact',
    label: '6 Complete Canons Combined',
    description:
      'Entire Quran + All 4 Gospels + Bhagavad Gita + Dhammapada + Tao Te Ching + 1 Enoch in one mega-context.',
    approxPassages: 12200,
    approxTokens: 390_000,
    textIds: ['quran', 'nt', 'gita', 'dhammapada', 'tao', 'enoch'],
  },
] as const;

export function getSavantScopeInfo(scope: SavantScopeId): SavantScopeInfo {
  const found = SAVANT_SCOPES.find((s) => s.id === scope);
  if (!found) throw new Error(`Unknown Savant scope: ${scope}`);
  return found;
}

export interface LoadedCanonRow {
  passageKey: string;
  textId: TextId;
  book: string;
  chapter: number;
  verse: number;
  originalText: string | null;
  translation: string;
}

export interface LoadedCanon {
  scope: SavantScopeInfo;
  systemPrompt: string;
  byKey: Map<string, LoadedCanonRow>;
  passagesRead: number;
}

const canonCache = new LruCache<LoadedCanon>({ ttlMs: 30 * 60_000, max: 6 });
const resultCache = new LruCache<SavantDeepReadResult>({ ttlMs: 6 * 60 * 60_000, max: 64 });

export function clearSavantDeepReadCaches(): void {
  canonCache.clear();
  resultCache.clear();
}

export function buildSystemPrompt(scope: SavantScopeInfo, rows: LoadedCanonRow[]): string {
  const header = [
    'You are a strict primary-source scripture index for Ilm. Below is the COMPLETE verbatim canon.',
    `Scope: ${scope.label}.`,
    'Zero-prose rule: NEVER write commentary, explanations, or theological interpretation.',
    'Return ONLY valid JSON matching the requested schema, citing ONLY exact passageKey strings that appear verbatim in brackets below.',
    'If the canon does not address the query, return verdict "unaddressed" and an empty findings array.',
    '',
    '--- BEGIN CANON ---',
  ].join('\n');

  const lines = new Array<string>(rows.length);
  for (let i = 0; i < rows.length; i += 1) {
    const r = rows[i];
    const clean = r.translation.replace(/\s+/g, ' ').trim();
    lines[i] = `[${r.passageKey}] ${clean}`;
  }

  return `${header}\n${lines.join('\n')}\n--- END CANON ---`;
}

/** The dynamic half of the Savant request; the system prefix stays fixed. */
export function buildSavantUserPrompt(query: string): string {
  return [
    `Research query: ${query}`,
    '',
    'Scan the ENTIRE canon in the system message from start to finish (do not stop at the first few matches).',
    'Return up to 10 of the strongest, most diverse primary-source passages across the whole canon that answer or illuminate this query — including indirect metaphors, allusions, narratives, or counterpoints when relevant.',
    'For each finding, provide:',
    '- passageKey: EXACT key from [brackets] in the canon above',
    '- role: direct | metaphor | narrative | counterpoint | allusion',
    '- confidence: 0..1',
    '- matchedSpan: short verbatim phrase (<= 80 chars) copied directly from that passage (no commentary)',
  ].join('\n');
}

async function loadScopeCanonFromDb(scopeId: SavantScopeId): Promise<LoadedCanon> {
  const cached = canonCache.get(scopeId);
  if (cached) return cached;

  const scope = getSavantScopeInfo(scopeId);
  const where =
    scopeId === 'gospels'
      ? { textId: 'nt', bookSlug: { in: GOSPEL_BOOKS } }
      : scopeId === 'all-compact'
        ? {
            OR: [
              { textId: { in: ['quran', 'gita', 'dhammapada', 'tao', 'enoch'] } },
              { textId: 'nt', bookSlug: { in: GOSPEL_BOOKS } },
            ],
          }
        : { textId: { in: scope.textIds } };

  const rawRows = await prisma.passage.findMany({
    where,
    select: {
      passageKey: true,
      textId: true,
      bookSlug: true,
      chapterNum: true,
      verseNum: true,
      originalText: true,
      primaryTranslation: true,
    },
    orderBy: [{ textId: 'asc' }, { verseOrder: 'asc' }],
  });

  const rows: LoadedCanonRow[] = rawRows.map((r) => ({
    passageKey: r.passageKey,
    textId: r.textId as TextId,
    book: r.bookSlug,
    chapter: r.chapterNum,
    verse: r.verseNum,
    originalText: r.originalText || null,
    translation: r.primaryTranslation,
  }));

  const byKey = new Map<string, LoadedCanonRow>();
  for (const r of rows) {
    byKey.set(r.passageKey, r);
  }

  const loaded: LoadedCanon = {
    scope,
    systemPrompt: buildSystemPrompt(scope, rows),
    byKey,
    passagesRead: rows.length,
  };
  canonCache.set(scopeId, loaded);
  return loaded;
}

interface RawSavantDeepReadPayload {
  verdict: 'addressed' | 'partial' | 'unaddressed';
  findings: Array<{
    passageKey: string;
    role: SavantEvidenceRole;
    confidence: number;
    matchedSpan: string | null;
  }>;
}

const DEEP_READ_JSON_SCHEMA: Record<string, unknown> = {
  type: 'object',
  additionalProperties: false,
  required: ['verdict', 'findings'],
  properties: {
    verdict: { type: 'string', enum: ['addressed', 'partial', 'unaddressed'] },
    findings: {
      type: 'array',
      maxItems: 15,
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['passageKey', 'role', 'confidence', 'matchedSpan'],
        properties: {
          passageKey: { type: 'string' },
          role: { type: 'string', enum: ['direct', 'metaphor', 'narrative', 'counterpoint', 'allusion'] },
          confidence: { type: 'number', minimum: 0, maximum: 1 },
          matchedSpan: { type: ['string', 'null'] },
        },
      },
    },
  },
};

function parseRawSavantPayload(value: unknown): RawSavantDeepReadPayload {
  if (!value || typeof value !== 'object') {
    throw new Error('Savant deep-read payload must be an object');
  }
  const obj = value as Record<string, unknown>;
  const verdict =
    obj.verdict === 'addressed' || obj.verdict === 'partial' || obj.verdict === 'unaddressed' ? obj.verdict : 'partial';
  const rawList = Array.isArray(obj.findings) ? obj.findings : [];
  const findings: RawSavantDeepReadPayload['findings'] = [];

  for (const entry of rawList.slice(0, 15)) {
    if (!entry || typeof entry !== 'object') continue;
    const item = entry as Record<string, unknown>;
    const passageKey = typeof item.passageKey === 'string' ? item.passageKey.trim() : '';
    if (!passageKey) continue;
    const parsedRole = SavantEvidenceRoleSchema.safeParse(item.role);
    const role: SavantEvidenceRole = parsedRole.success ? parsedRole.data : 'direct';
    const rawConf = typeof item.confidence === 'number' && Number.isFinite(item.confidence) ? item.confidence : 0.75;
    const confidence = Math.round(Math.min(1, Math.max(0, rawConf)) * 1000) / 1000;
    const rawSpan = typeof item.matchedSpan === 'string' ? item.matchedSpan.trim() : '';
    const matchedSpan = rawSpan.length > 0 ? rawSpan.slice(0, 220) : null;
    findings.push({ passageKey, role, confidence, matchedSpan });
  }

  return { verdict, findings };
}

/**
 * Anti-hallucination guard: keeps ONLY passageKeys verified to exist in the
 * loaded canon, deduplicates them, and hydrates verbatim text & links.
 */
export function hydrateVerifiedFindings(
  rawFindings: RawSavantDeepReadPayload['findings'],
  byKey: Map<string, LoadedCanonRow>,
): SavantFinding[] {
  const seen = new Set<string>();
  const hydrated: SavantFinding[] = [];

  for (const item of rawFindings) {
    if (seen.has(item.passageKey)) continue;
    const row = byKey.get(item.passageKey);
    if (!row) continue;
    seen.add(item.passageKey);
    hydrated.push({
      passageKey: row.passageKey,
      textId: row.textId,
      book: row.book,
      chapter: row.chapter,
      verse: row.verse,
      reference: row.textId === 'quran' ? `Quran ${row.book}:${row.verse}` : `${row.book} ${row.chapter}:${row.verse}`,
      url: passageWebUrl(row.passageKey),
      originalText: row.originalText,
      translation: row.translation,
      role: item.role,
      confidence: item.confidence,
      matchedSpan: item.matchedSpan,
    });
  }

  return hydrated;
}

export function computeFindingDistribution(findings: SavantFinding[]): SavantDistributionBucket[] {
  const counts = new Map<string, SavantDistributionBucket>();
  for (const f of findings) {
    const label = f.textId === 'quran' ? `Surah ${f.book}` : f.book;
    const key = `${f.textId}:${label}`;
    const existing = counts.get(key);
    if (existing) {
      existing.count += 1;
    } else {
      counts.set(key, { label, count: 1, textId: f.textId });
    }
  }
  return [...counts.values()].sort((a, b) => b.count - a.count).slice(0, 10);
}

function recordSavantProductUsage(
  event: SavantUsageEventInput,
  findings: SavantFinding[] = [],
): void {
  void recordProductUsage({ surface: 'savant', category: 'total', key: 'deep_read' });
  void recordProductUsage({ surface: 'savant', category: 'scope', key: event.scope });
  void recordProductUsage({ surface: 'savant', category: 'source', key: event.source });
  void recordProductUsage({
    surface: 'savant',
    category: 'prefix_cache',
    key: event.cached ? 'hit' : 'miss',
  });
  for (const finding of findings.slice(0, 10)) {
    void recordProductUsage({ surface: 'savant', category: 'text', key: finding.textId });
    void recordProductUsage({
      surface: 'savant',
      category: 'tradition',
      key: TEXT_TRADITION_ID[finding.textId] ?? 'unknown',
    });
  }
}

export interface SavantDeepReadDeps {
  savantClient?: SavantClient;
  loadCanon?: (scope: SavantScopeId) => Promise<LoadedCanon>;
  fallbackSearch?: typeof searchPassages;
  /** Who to meter. Omitted by tests and internal callers with no reader. */
  quotaSubject?: SavantSubject;
  /** Durable ledger writer. Defaults to the shared Savant usage ledger. */
  persistUsage?: (event: SavantUsageEventInput) => Promise<void>;
}

export async function runSavantDeepRead(
  scopeId: SavantScopeId,
  rawQuery: string,
  deps: SavantDeepReadDeps = {},
): Promise<SavantDeepReadResult> {
  const query = rawQuery.trim();
  const scope = getSavantScopeInfo(scopeId);
  const cacheKey = `${scopeId}::${query.toLowerCase()}`;

  const startedAt = Date.now();
  const savant = deps.savantClient ?? getSavantClient();
  const loadCanon = deps.loadCanon ?? loadScopeCanonFromDb;
  const fallbackSearch = deps.fallbackSearch ?? searchPassages;
  const persistUsage = deps.persistUsage ?? recordSavantUsageEvent;

  const persist = async (
    event: SavantUsageEventInput,
    findings: SavantFinding[] = [],
  ): Promise<void> => {
    try {
      await persistUsage(event);
    } catch (error) {
      console.error('[savant-ledger] could not persist deep-read usage', error);
    }
    recordSavantProductUsage(event, findings);
    return;
  };

  const buildFallback = async (
    reason: string,
    passagesRead = scope.approxPassages,
    outcome: SavantOutcome = 'derived',
    persistDerived = true,
  ): Promise<SavantDeepReadResult> => {
    const search = await fallbackSearch({
      query,
      limit: 18,
      offset: 0,
      includeScores: true,
      semantic: true,
      expand: true,
      filters: { texts: scope.textIds },
    });

    const filtered = search.results.filter((r) => {
      if (scopeId === 'gospels') return r.passage.textId === 'nt' && GOSPEL_BOOKS.includes(r.passage.book);
      if (scopeId === 'all-compact' && r.passage.textId === 'nt') {
        return GOSPEL_BOOKS.includes(r.passage.book);
      }
      return true;
    });

    const findings: SavantFinding[] = filtered.slice(0, 10).map((r) => ({
      passageKey: r.passage.passageKey,
      textId: r.passage.textId as TextId,
      book: r.passage.book,
      chapter: r.passage.chapter,
      verse: r.passage.verse,
      reference:
        r.passage.textId === 'quran'
          ? `Quran ${r.passage.book}:${r.passage.verse}`
          : `${r.passage.book} ${r.passage.chapter}:${r.passage.verse}`,
      url: passageWebUrl(r.passage.passageKey),
      originalText: r.passage.originalText ?? null,
      translation: r.passage.translation,
      role: 'direct',
      confidence: Math.round(Math.min(1, Math.max(0, r.score)) * 1000) / 1000,
      matchedSpan: null,
    }));

    const verdict: SavantDeepReadResult['verdict'] =
      search.verdict === 'addressed' || search.verdict === 'partial' || search.verdict === 'unaddressed'
        ? search.verdict
        : findings.length > 0
          ? 'partial'
          : 'unaddressed';

    recordSavantOutcome(outcome, scope.id, reason);
    if (persistDerived) {
      await persist({
        scope: scope.id,
        source: 'derived',
        cached: false,
        fallbackReason: reason,
        estimatedCostUsd: 0,
        passagesRead,
        inputTokens: 0,
        cachedInputTokens: 0,
        outputTokens: 0,
        latencyMs: Math.max(1, Date.now() - startedAt),
        findingsCount: findings.length,
      },
      findings,
    );
}
    return {
      scope: scope.id,
      scopeLabel: scope.label,
      query,
      verdict,
      source: 'derived',
      fallbackReason: reason,
      findings,
      distribution: computeFindingDistribution(findings),
      telemetry: {
        model: null,
        passagesRead,
        inputTokens: 0,
        cachedInputTokens: 0,
        outputTokens: 0,
        latencyMs: Math.max(1, Date.now() - startedAt),
        cached: false,
        estimatedCostUsd: 0,
      },
      zeroProse: true,
    };
  };

  if (!savant.available) {
    return buildFallback('SubQ Savant is not configured; showing deterministic ranked search.');
  }

  // The allowance is checked before the cache. A cached answer is still a deep
  // read, so serving it for free would let a reader who exhausted their quota
  // keep getting it by replaying the same query. A hit costs no model call, but
  // it still consumes the caller's allowance.
  if (deps.quotaSubject) {
    const quota = await getSavantQuota(deps.quotaSubject);
    if (quota.exhausted) {
      recordSavantOutcome('budget', scope.id, 'Savant quota exhausted before the model call');
      throw new SavantQuotaError(quota);
    }
  }

  const cachedHit = resultCache.get(cacheKey);
  if (cachedHit) {
    if (deps.quotaSubject && !(await consumeSavantQuota(deps.quotaSubject))) {
      const quota = await getSavantQuota(deps.quotaSubject);
      recordSavantOutcome('budget', scope.id, 'Savant quota exhausted on cached deep read');
      throw new SavantQuotaError(quota);
    }
    await persist({
      scope: scope.id,
      source: 'savant',
      cached: true,
      fallbackReason: null,
      estimatedCostUsd: 0,
      passagesRead: 0,
      inputTokens: 0,
      cachedInputTokens: 0,
      outputTokens: 0,
      latencyMs: 1,
      findingsCount: cachedHit.findings.length,
    },
    cachedHit.findings,
  );
  recordSavantOutcome('success', scope.id, 'cache hit');
    return {
      ...cachedHit,
      telemetry: { ...cachedHit.telemetry, cached: true, latencyMs: 1 },
    };
  }

  let canon: LoadedCanon;
  try {
    canon = await loadCanon(scopeId);
  } catch {
    return buildFallback('Could not load full canon context; showing deterministic ranked search.');
  }

  try {
    const userPrompt = buildSavantUserPrompt(query);

    const res = await savant.generateJson({
      system: canon.systemPrompt,
      prompt: userPrompt,
      schemaName: 'ilm_savant_whole_canon_deep_read',
      jsonSchema: DEEP_READ_JSON_SCHEMA,
      parse: parseRawSavantPayload,
      maxTokens: 4096,
      timeoutMs: 90_000,
      reasoningEffort: 'low',
    });

    // The model call succeeded, so this one is spent. If the quota ledger write
    // fails, persist the actual cost before degrading to derived; a fallback
    // response must not erase a billed call.
    const findings = hydrateVerifiedFindings(res.data.findings, canon.byKey);
    if (deps.quotaSubject) {
      let consumed = false;
      let quotaError: unknown = null;
      try {
        consumed = await consumeSavantQuota(deps.quotaSubject);
      } catch (error) {
        consumed = false;
        quotaError = error;
      }
      if (!consumed) {
        const telemetry = {
          passagesRead: canon.passagesRead,
          inputTokens: res.usage.inputTokens,
          cachedInputTokens: res.usage.cachedInputTokens,
          outputTokens: res.usage.outputTokens,
          latencyMs: Math.max(1, res.latencyMs || Date.now() - startedAt),
          estimatedCostUsd: estimateSavantCostUsd(res.usage),
        };
        await persist({
          scope: scope.id,
          source: 'savant',
          cached: false,
          fallbackReason: 'quota_write_failed',
          estimatedCostUsd: telemetry.estimatedCostUsd,
          passagesRead: telemetry.passagesRead,
          inputTokens: telemetry.inputTokens,
          cachedInputTokens: telemetry.cachedInputTokens,
          outputTokens: telemetry.outputTokens,
          latencyMs: telemetry.latencyMs,
          findingsCount: findings.length,
                  },
                  findings,
                );
                if (quotaError) {
          console.error('[savant-ledger] post-call quota write failed; persisted actual spend', {
            scope: scope.id,
            estimatedCostUsd: telemetry.estimatedCostUsd,
            fallbackReason: 'quota_write_failed',
            error: quotaError,
          });
        }
        const reason = quotaError
          ? 'Quota write failed after Savant model success; ledger records actual spend.'
          : 'Quota limit reached after Savant model success; ledger records actual spend.';
        return buildFallback(`${reason} Showing deterministic ranked search.`, canon.passagesRead, 'budget', false);
      }
    }

    const verdict: SavantDeepReadResult['verdict'] = findings.length === 0 ? 'unaddressed' : res.data.verdict;

    const report: SavantDeepReadResult = {
      scope: scope.id,
      scopeLabel: scope.label,
      query,
      verdict,
      source: 'savant',
      fallbackReason: null,
      findings,
      distribution: computeFindingDistribution(findings),
      telemetry: {
        model: res.model,
        passagesRead: canon.passagesRead,
        inputTokens: res.usage.inputTokens,
        cachedInputTokens: res.usage.cachedInputTokens,
        outputTokens: res.usage.outputTokens,
        latencyMs: Math.max(1, res.latencyMs || Date.now() - startedAt),
        cached: res.cached,
        estimatedCostUsd: estimateSavantCostUsd(res.usage),
      },
      zeroProse: true,
    };

    resultCache.set(cacheKey, report);
    await persist({
      scope: scope.id,
      source: 'savant',
      cached: false,
      fallbackReason: null,
      estimatedCostUsd: report.telemetry.estimatedCostUsd,
      passagesRead: canon.passagesRead,
      inputTokens: res.usage.inputTokens,
      cachedInputTokens: res.usage.cachedInputTokens,
      outputTokens: res.usage.outputTokens,
      latencyMs: report.telemetry.latencyMs,
      findingsCount: findings.length,
    },
    findings,
  );
  recordSavantOutcome('success', scope.id, null);
    return report;
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Savant unavailable';
    const outcome: SavantOutcome = /rate|429|cooldown|cooling/i.test(msg)
      ? 'rate_limit'
      : /budget|cap|quota/i.test(msg)
        ? 'budget'
        : 'error';
    return buildFallback(
      `SubQ Savant fallback (${msg}); showing deterministic ranked search.`,
      canon.passagesRead,
      outcome,
    );
  }
}
