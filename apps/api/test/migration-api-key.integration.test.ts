import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { prisma } from '../src/services/passage';
import { mintLicense } from '../src/services/licenses';

// End-to-end guard for the production deployment path: apply the Prisma
// migrations to a real Postgres, boot the API against the migrated schema plus
// the pack, and prove that a licensed request can use the new columns while an
// anonymous expensive request is still rejected. Run with:
//   INTEGRATION=1 DATABASE_URL=... npx vitest run test/migration-api-key.integration.test.ts
const enabled = process.env.INTEGRATION === '1' && Boolean(process.env.DATABASE_URL);

const apiRoot = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const repoRoot = path.resolve(apiRoot, '../..');
const tsxBin = path.join(repoRoot, 'node_modules', '.bin', 'tsx');

function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      server.close(() => resolve(port));
    });
  });
}

async function waitForHealth(baseUrl: string, child: ChildProcess): Promise<void> {
  const deadline = Date.now() + 45_000;
  let lastError = 'no response';
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`API exited before becoming ready (code ${child.exitCode})`);
    }
    try {
      const response = await fetch(`${baseUrl}/health`, { signal: AbortSignal.timeout(2_000) });
      if (response.ok) return;
      lastError = `HTTP ${response.status}`;
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`API did not become ready: ${lastError}`);
}

describe.skipIf(!enabled)('migration and keyed API smoke', () => {
  let server: ChildProcess | undefined;
  let baseUrl = '';
  let licenseKey = '';
  let licenseId = '';

  beforeAll(async () => {
    // CI already runs db:deploy, but making the test self-contained means a
    // local or ad-hoc run still exercises the exact migration path.
    execFileSync('npx', ['prisma', 'migrate', 'deploy'], {
      cwd: apiRoot,
      env: process.env,
      stdio: 'pipe',
    });

    const ledger = await prisma.$queryRaw<Array<{ ledger: string | null; quota: string | null; has_daily_quota: boolean }>>`
      SELECT to_regclass('public.ai_spend_ledger')::text AS ledger,
             to_regclass('public.api_quota_daily')::text AS quota,
             EXISTS(
               SELECT 1 FROM information_schema.columns
               WHERE table_name = 'licenses' AND column_name = 'api_daily_quota'
             ) AS has_daily_quota
    `;
    expect(ledger[0]?.ledger).toBe('ai_spend_ledger');
    expect(ledger[0]?.quota).toBe('api_quota_daily');
    expect(ledger[0]?.has_daily_quota).toBe(true);

    const minted = await mintLicense({ tier: 'developer', apiDailyQuota: 100 });
    licenseKey = minted.rawKey;
    licenseId = minted.license.id;

    const port = await getFreePort();
    baseUrl = `http://127.0.0.1:${port}`;
    const logs: string[] = [];
    server = spawn(
      tsxBin,
      ['src/index.ts'],
      {
        cwd: apiRoot,
        env: {
          ...process.env,
          NODE_ENV: 'test',
          PORT: String(port),
          HOST: '127.0.0.1',
          ILM_STORAGE: 'pack',
          SEARCH_ENGINE: 'compact',
          SKIP_MIGRATE: '1',
          JUDGE_MODE: 'jev-first',
          ALLOW_LAYA: '0',
          ALLOW_LOCAL_JUDGE: '0',
          TYPESAFE_API_KEY: '',
          EDGE_AUTH_SECRET: 'test-edge',
          EDGE_SECRET: '',
          ADMIN_TOKEN: 'test-admin',
          JEV_LEDGER_BACKEND: 'memory',
          JEV_DAILY_LIMIT_USD: '100',
          LOG_LEVEL: 'error',
        },
        stdio: ['ignore', 'pipe', 'pipe'],
      }
    );
    server.stdout?.on('data', (chunk) => logs.push(chunk.toString()));
    server.stderr?.on('data', (chunk) => logs.push(chunk.toString()));
    server.on('exit', (code, signal) => {
      if (code !== 0 && code !== null) logs.push(`exit ${code} signal ${signal}`);
    });

    await waitForHealth(baseUrl, server);
  }, 60_000);

  afterAll(async () => {
    if (server) {
      server.kill('SIGTERM');
      await new Promise((resolve) => server?.once('exit', resolve));
    }
    if (licenseId) {
      await prisma.license.deleteMany({ where: { id: licenseId } }).catch(() => undefined);
    }
  });

  it('accepts a keyed catalog request against the migrated schema', async () => {
    const response = await fetch(`${baseUrl}/api/texts`, {
      headers: { 'x-api-key': licenseKey },
      signal: AbortSignal.timeout(20_000),
    });

    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      success?: boolean;
      data?: { texts?: unknown[] };
    };
    expect(body.success).toBe(true);
    expect(Array.isArray(body.data?.texts)).toBe(true);
    expect((body.data?.texts?.length ?? 0)).toBeGreaterThan(0);
  });

  it('restricts /metrics to edge or internal requests and exposes Jev counters', async () => {
    const denied = await fetch(`${baseUrl}/metrics`, { signal: AbortSignal.timeout(10_000) });
    expect(denied.status).toBe(403);

    const response = await fetch(`${baseUrl}/metrics`, {
      headers: { 'x-ilm-edge': 'test-edge' },
      signal: AbortSignal.timeout(10_000),
    });
    expect(response.status).toBe(200);
    const metrics = await response.text();
    expect(metrics).toContain('ilm_jev_busy_rejections_total');
    expect(metrics).toContain('ilm_jev_budget_exhausted_total');
    expect(metrics).toContain('ilm_jev_provider_errors_total');
  });

  it('returns an admin-gated ops snapshot with ledger, quotas, and recent events', async () => {
    const denied = await fetch(`${baseUrl}/api/admin/ops`, { signal: AbortSignal.timeout(10_000) });
    expect(denied.status).toBe(401);

    const response = await fetch(`${baseUrl}/api/admin/ops`, {
      headers: { 'x-admin-token': 'test-admin' },
      signal: AbortSignal.timeout(10_000),
    });
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      data?: {
        ledger?: { available?: boolean; spentCents?: number; limitCents?: number };
        quotas?: { available?: boolean; trackedKeys?: number };
        licenses?: { available?: boolean; total?: number };
        jev?: { events?: unknown[] };
      };
    };
    expect(body.data?.ledger?.available).toBe(true);
    expect(typeof body.data?.ledger?.spentCents).toBe('number');
    expect(typeof body.data?.ledger?.limitCents).toBe('number');
    expect(body.data?.quotas?.available).toBe(true);
    expect(typeof body.data?.quotas?.trackedKeys).toBe('number');
    expect(body.data?.licenses?.available).toBe(true);
    expect(typeof body.data?.licenses?.total).toBe('number');
    expect(Array.isArray(body.data?.jev?.events)).toBe(true);
  });

  it('rejects anonymous expensive search without the edge secret', async () => {
    const response = await fetch(`${baseUrl}/api/search`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ query: 'mercy', limit: 2 }),
      signal: AbortSignal.timeout(5_000),
    });

    expect(response.status).toBe(403);
    const body = (await response.json()) as { error?: { code?: string } };
    expect(body.error?.code).toBe('EDGE_ORIGIN_REQUIRED');
  });
});