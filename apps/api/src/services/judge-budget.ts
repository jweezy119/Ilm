/**
 * Compatibility seam for the shared Jev ledger.
 *
 * Callers used to get a synchronous per-process cap. The real enforcement is
 * now async and shared: reserve before the provider, reconcile after. This
 * module keeps the old names and the synchronous `judgeBudget()` health helper
 * working, while `reserveJudgeCall` and `recordJudgeUsage` are async so the
 * judge client can await the durable check.
 */

import {
  judgeBudget,
  getJevBudgetSnapshot,
  resetJudgeBudget,
  reserveJevCall,
  confirmJevUsage,
  releaseJevCall,
  type JudgeBudgetSnapshot,
  type JevReservation,
} from './jev-ledger';

export {
  judgeBudget,
  getJevBudgetSnapshot,
  resetJudgeBudget,
  reserveJevCall,
  confirmJevUsage,
  releaseJevCall,
};
export type { JudgeBudgetSnapshot, JevReservation };

/**
 * Resolve whether a Jev call may proceed, reserving its estimated cost.
 * Returns false (and records the refusal) when the shared cap is exhausted or
 * the ledger is unavailable.
 */
export async function reserveJudgeCall(estimatedInputTokens = 0): Promise<boolean> {
  return (await reserveJevCall(estimatedInputTokens)) !== null;
}

/**
 * Record actual token usage against the reservation. This must be awaited by
 * the judge client; a failure here must not fail the reader's request, so the
 * ledger logs and continues.
 */
export async function recordJudgeUsage(
  inputTokens: number,
  outputTokens = 0,
  reservation?: JevReservation
): Promise<void> {
  void outputTokens;
  if (reservation) {
    await confirmJevUsage(reservation, inputTokens);
    return;
  }

  // Compatibility for callers that only have a token count: reserve the same
  // estimate, then reconcile it. In production the judge client already holds
  // the reservation and passes it in, so this path is not used for provider
  // calls.
  const held = await reserveJevCall(inputTokens);
  if (held) await confirmJevUsage(held, inputTokens);
}
