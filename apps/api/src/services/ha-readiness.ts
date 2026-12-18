/**
 * Reports whether the current configuration is safe to run as an active-active
 * API. This is deliberately a readiness report, not a claim: the remaining
 * per-process state is real, and reporting "ready" without fixing it would be
 * worse than showing the blockers.
 */
export function expectedApiInstances(): number {
  const parsed = Number(process.env.EXPECTED_API_INSTANCES ?? 1);
  return Number.isFinite(parsed) && parsed >= 1 ? Math.floor(parsed) : 1;
}

export interface HaReadiness {
  expectedApiInstances: number;
  ready: boolean;
  blockers: string[];
}

export function getHaReadiness(
  expected = expectedApiInstances()
): HaReadiness {
  if (expected <= 1) {
    return { expectedApiInstances: 1, ready: true, blockers: [] };
  }

  return {
    expectedApiInstances: expected,
    ready: false,
    blockers: [
      'Savant and judge budgets are per process; divide per-instance budgets by the expected instance count or move spend tracking to shared storage.',
      'License verification is cached per process; a revoked key can remain valid on other instances for up to the 60s cache TTL.',
      'Admin login rate limiting and session issuance are per web process; use an edge or shared store for brute-force protection.',
    ],
  };
}