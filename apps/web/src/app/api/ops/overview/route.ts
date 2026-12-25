import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';
import { proxyAdmin } from '@/lib/admin-proxy';
import { allowOpsFields, textTotals, type OpsSnapshot, type OpsSystem } from '@/lib/ops';

function privateHeaders(): Headers {
  const headers = new Headers({
    'Cache-Control': 'no-store, max-age=0',
    'X-Robots-Tag': 'noindex, nofollow',
  });
  return headers;
}

async function fetchJson(url: string, timeoutMs = 4_000): Promise<{ ok: boolean; data: unknown; error?: string }> {
  try {
    const response = await fetch(url, {
      cache: 'no-store',
      signal: AbortSignal.timeout(timeoutMs),
    });
    const data = await response.json().catch(() => null);
    return { ok: response.ok, data, error: response.ok ? undefined : `HTTP ${response.status}` };
  } catch (error) {
    return { ok: false, data: null, error: error instanceof Error ? error.message : 'request failed' };
  }
}

/**
 * /api/ops/overview — the only data path for /ops.
 *
 * It reuses the admin session proxy (HttpOnly cookie + server-side ADMIN_TOKEN)
 * and adds the public health/ready/texts probes. Unknown fields from the API
 * are deliberately dropped so a future response cannot leak a secret or an
 * operational identifier into the browser.
 */
export async function GET(request: NextRequest): Promise<Response> {
  const upstream = await proxyAdmin(request, ['ops']);
  const headers = privateHeaders();
  if (!upstream.ok) {
    return new Response(await upstream.text(), { status: upstream.status, headers });
  }

  const envelope = (await upstream.json().catch(() => null)) as { data?: Partial<OpsSnapshot> } | null;
  const payload = envelope?.data ?? null;
  if (!payload) {
    return NextResponse.json(
      { success: false, error: { code: 'BAD_UPSTREAM', message: 'Ops data was not readable' } },
      { status: 502, headers }
    );
  }

  const internal = process.env.NEXT_INTERNAL_API_URL?.trim();
  let system: OpsSystem | null = null;
  let systemError: string | null = null;
  if (!internal) {
    systemError = 'NEXT_INTERNAL_API_URL is not set';
  } else {
    const [health, ready, texts] = await Promise.all([
      fetchJson(`${internal}/health`),
      fetchJson(`${internal}/ready`),
      fetchJson(`${internal}/api/texts`),
    ]);
    const failures = [health, ready, texts].filter((result) => !result.ok).map((result) => result.error ?? 'unknown');
    const textsData = texts.ok
      ? (texts.data as {
          data?: {
            texts?: unknown[];
            traditionsCount?: number;
            manifest?: unknown;
          };
        } | null)
      : null;
    system = {
      health: health.ok ? health.data : null,
      ready: ready.ok ? ready.data : null,
      manifest: textsData?.data?.manifest ?? null,
      texts: textsData ? textTotals(textsData.data?.texts, textsData.data?.traditionsCount) : null,
    };
    if (failures.length > 0) systemError = failures.join('; ');
  }

  const snapshot: OpsSnapshot = {
    generatedAt: String(payload.generatedAt ?? new Date().toISOString()),
    day: String(payload.day ?? new Date().toISOString().slice(0, 10)),
    process: payload.process ?? null,
    metrics: payload.metrics ?? null,
    metricsError: payload.metricsError ?? null,
    jev: payload.jev ?? null,
    jevError: payload.jevError ?? null,
    budget: payload.budget ?? null,
    budgetError: payload.budgetError ?? null,
    ledger: payload.ledger ?? {
      day: snapshotDay(),
      spentCents: 0,
      limitCents: 0,
      spentUsd: 0,
      limitUsd: null,
      percent: 0,
      exhausted: false,
      available: false,
    },
    usageLedger: (payload.usageLedger as OpsSnapshot['usageLedger'] | null) ?? null,
    quotas: payload.quotas ?? {
      day: snapshotDay(),
      trackedKeys: 0,
      usedTotal: 0,
      available: false,
    },
    licenses: payload.licenses ?? {
      total: 0,
      active: 0,
      revoked: 0,
      free: 0,
      available: false,
    },
    system,
    systemError,
    savant: payload.savant ?? null,
    savantError: payload.savantError ?? null,
    costByFeature: Array.isArray(payload.costByFeature) ? (payload.costByFeature as OpsSnapshot['costByFeature']) : [],
    usageByFeature: Array.isArray(payload.usageByFeature)
      ? (payload.usageByFeature as OpsSnapshot['usageByFeature'])
      : [],
    efficiency: (payload.efficiency as OpsSnapshot['efficiency'] | null) ?? null,
    laya: payload.laya ?? null,
    layaError: payload.layaError ?? null,
    judgeRouting: (payload.judgeRouting as OpsSnapshot['judgeRouting'] | null) ?? null,
    judgeTelemetry: Array.isArray(payload.judgeTelemetry)
      ? (payload.judgeTelemetry as OpsSnapshot['judgeTelemetry'])
      : null,
    events: Array.isArray(payload.events) ? payload.events : [],
  };

  const safeSnapshot = allowOpsFields(snapshot as unknown as Record<string, unknown>) as unknown as OpsSnapshot;
  return NextResponse.json(safeSnapshot, { status: 200, headers });
}

function snapshotDay(): string {
  return new Date().toISOString().slice(0, 10);
}