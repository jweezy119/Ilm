import { afterEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { GET } from './route';
import { ADMIN_SESSION_COOKIE, createAdminSession } from '@/lib/admin-session';

const originalInternal = process.env.NEXT_INTERNAL_API_URL;
const originalSecret = process.env.ADMIN_SESSION_SECRET;
const originalToken = process.env.ADMIN_TOKEN;

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  if (originalInternal === undefined) delete process.env.NEXT_INTERNAL_API_URL;
  else process.env.NEXT_INTERNAL_API_URL = originalInternal;
  if (originalSecret === undefined) delete process.env.ADMIN_SESSION_SECRET;
  else process.env.ADMIN_SESSION_SECRET = originalSecret;
  if (originalToken === undefined) delete process.env.ADMIN_TOKEN;
  else process.env.ADMIN_TOKEN = originalToken;
});

function requestWithSession(): NextRequest {
  return new NextRequest('http://localhost/api/ops/overview', {
    headers: { cookie: `${ADMIN_SESSION_COOKIE}=${createAdminSession()}` },
  });
}

describe('ops overview proxy', () => {
  it('rejects an unauthenticated request without calling upstream', async () => {
    process.env.ADMIN_SESSION_SECRET = 'test-session-secret';
    process.env.ADMIN_TOKEN = 'test-admin-token';
    process.env.NEXT_INTERNAL_API_URL = 'http://ilm-api.internal:4000';
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const response = await GET(new NextRequest('http://localhost/api/ops/overview'));

    expect(response.status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(response.headers.get('cache-control')).toContain('no-store');
    expect(response.headers.get('x-robots-tag')).toContain('noindex');
  });

  it('returns the allowlisted ops snapshot and system probes without secrets', async () => {
    process.env.ADMIN_SESSION_SECRET = 'test-session-secret';
    process.env.ADMIN_TOKEN = 'test-admin-token';
    process.env.NEXT_INTERNAL_API_URL = 'http://ilm-api.internal:4000';

    const upstream = {
      success: true,
      data: {
        generatedAt: '2026-12-21T18:00:00.000Z',
        day: '2026-12-21',
        metrics: {
          endpoints: [],
          rateLimits: { totalHits: 0, byRoute: [] },
          savant: { totalCalls: 0, totalCostUsd: 0, overallCacheHitRatio: 0, fallbacks: {}, byScope: [] },
          uptimeSeconds: 10,
        },
        metricsError: null,
        jev: {
          callsByPriority: { key: 1, anon: 2 },
          callsByOutcome: { jev: 1, laya: 0, derived: 2, busy: 0, budget: 0, provider_error: 1 },
          busyRejections: 0,
          queueWaitMs: 100,
          budgetExhausted: 0,
          providerErrors: 1,
          events: [{ at: '2026-12-21T17:59:00.000Z', kind: 'provider_error' }],
        },
        jevError: null,
        budget: { spentUsd: 1, spentCents: 100, limitUsd: 2, exhausted: false, refused: 0 },
        budgetError: null,
        ledger: {
          day: '2026-12-21',
          spentCents: 100,
          limitCents: 200,
          spentUsd: 1,
          limitUsd: 2,
          percent: 50,
          exhausted: false,
          available: true,
        },
        usageLedger: {
          failures: 1,
          lastError: {
            at: '2026-12-21T18:00:00.000Z',
            code: '22003',
            message: 'ERROR: integer out of range',
            feature: 'weigh',
            outcome: 'success',
            inputTokens: 2147483647,
            outputTokens: 2147483647,
            costCents: 2147483647,
            latencyMsSum: 2147483647,
            requestedInputTokens: 9007199254740991,
            requestedOutputTokens: 9007199254740991,
            requestedCostCents: 9007199254740991,
            requestedLatencyMsSum: 9007199254740991,
          },
        },
        quotas: { day: '2026-12-21', trackedKeys: 3, usedTotal: 10, available: true },
        licenses: { total: 4, active: 3, revoked: 1, free: 1, available: true },
        system: {
          health: { data: { ha: { expectedApiInstances: 2 } } },
          ready: { data: { manifest: { version: 'abc', generatedAt: '2026-12-21T17:00:00.000Z', stale: false, partial: false } } },
          texts: { textCount: 114, passageCount: 62154, bookCount: 114, themeCount: 78 },
        },
        systemError: null,
        costByFeature: [
          {
            feature: 'recommendations',
            callsToday: 3,
            calls7d: 10,
            costTodayUsd: 0.01,
            cost7dUsd: 0.03,
            tokens: 100,
            savantReads: 0,
            savantCostUsd: 0,
            layaCalls: 0,
            layaCostUsd: 0,
            jevPctOfCap: 0,
            derivedShare: 0,
          },
        ],
        usageByFeature: [
          {
            feature: 'recommendations',
            countsToday: 3,
            counts7d: 10,
            costTodayUsd: 0.01,
            cost7dUsd: 0.03,
            tokens: 100,
            savantReads: 0,
            savantCostUsd: 0,
            layaCalls: 0,
            layaCostUsd: 0,
            topTexts: [],
            topTraditions: [],
            topScopes: [],
            literalVsSemantic: {},
            jevVsDerived: { jev: 3, derived: 0 },
            cacheHitPct: 0,
            derivedShare: 0,
            jevPctOfCap: 0,
          },
        ],
        efficiency: {
          jevSpendUsd: 1,
          jevCapUsd: 2,
          jevPctOfCap: 50,
          savantSpendUsd: 0,
          savantCapUsd: 1,
          savantPctOfCap: 0,
          combinedSpendUsd: 1,
          savantPrefixCacheHitPct: 0,
          savantCostPerReadUsd: 0,
          savantAvgLatencyMs: 0,
          jevDerivedShare: 0,
          busy429ByRoute: [],
          projectedDailySpendUsd: 1,
          apiRssMb: 1,
          apiHeapUsedMb: 1,
          memoryLimitMb: 3072,
        },
        laya: {
          enabled: false,
          allowed: false,
          configured: false,
          mode: 'disabled',
          circuit: 'closed',
          consecutiveFailures: 0,
          inFlight: 0,
          cache: { size: 0, hits: 0, misses: 0, hitRate: 0 },
          reason: 'Disabled in production by ALLOW_LAYA guard',
          disabledReason: 'Disabled in production by ALLOW_LAYA guard',
          guardFlags: { ALLOW_LAYA: null, LOCAL_JUDGE_ENABLED: null },
          sidecarConfigured: false,
          costPerCallConfigured: false,
          callsByOutcome: { success: 0, error: 0, cache_hit: 0 },
          costUsd: 0,
          calls: 0,
          success: 0,
          errors: 0,
          cacheHits: 0,
          latencyMsSum: 0,
          daily: null,
          available: true,
          error: null,
        },
        // Must not survive the allowlist.
        secret: 'SUPER_SECRET_TOKEN',
        rawIp: '203.0.113.9',
        query: 'mercy',
      },
    };

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/api/admin/ops')) {
        return new Response(JSON.stringify(upstream), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.endsWith('/health')) {
        return Response.json({ success: true, data: { ha: { expectedApiInstances: 2 } } });
      }
      if (url.endsWith('/ready')) {
        return Response.json({
          success: true,
          data: { manifest: { version: 'abc', generatedAt: '2026-12-21T17:00:00.000Z', stale: false, partial: false } },
        });
      }
      if (url.endsWith('/api/texts')) {
        return Response.json({
          success: true,
          data: {
            texts: [{ passageCount: 10, bookCount: 2, themeCount: 3 }, { passageCount: 20, bookCount: 4, themeCount: 5 }],
            traditionsCount: 2,
            manifest: { version: 'texts-v7', generatedAt: '2026-12-21T17:00:00.000Z', stale: false, partial: false },
          },
        });
      }
      return new Response('not found', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const response = await GET(requestWithSession());
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toContain('no-store');
    expect(response.headers.get('x-robots-tag')).toContain('noindex');

    const body = (await response.json()) as Record<string, unknown>;
    expect(body.generatedAt).toBe('2026-12-21T18:00:00.000Z');
    expect(body.ledger).toMatchObject({ spentCents: 100, limitCents: 200, percent: 50 });
    expect(body.usageLedger).toMatchObject({
      failures: 1,
      lastError: expect.objectContaining({
        code: '22003',
        feature: 'weigh',
        inputTokens: 2147483647,
        requestedInputTokens: 9007199254740991,
      }),
    });
    expect(body.costByFeature).toEqual([
      expect.objectContaining({ feature: 'recommendations', callsToday: 3 }),
    ]);
    expect(body.usageByFeature).toEqual([
      expect.objectContaining({ feature: 'recommendations', countsToday: 3 }),
    ]);
    expect(body.efficiency).toMatchObject({ jevPctOfCap: 50, savantSpendUsd: 0 });
    expect(body.laya).toMatchObject({ enabled: false, circuit: 'closed', costUsd: 0 });
    expect(body.system).toMatchObject({
      texts: { textCount: 2, traditionCount: 2, passageCount: 30, bookCount: 6, themeCount: 8 },
      manifest: { version: 'texts-v7', generatedAt: '2026-12-21T17:00:00.000Z', stale: false, partial: false },
    });
    expect(JSON.stringify(body)).not.toContain('SUPER_SECRET_TOKEN');
    expect(JSON.stringify(body)).not.toContain('203.0.113.9');
    expect(JSON.stringify(body)).not.toContain('mercy');
  });
});