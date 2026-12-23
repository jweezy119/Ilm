'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { JourneyProgress } from '@ilm/shared';
import { api } from './api';

/**
 * Server-owned journey progress.
 *
 * The client never awards XP or holds a check answer key. It renders the
 * ledger's result and sends an idempotency key with each deliberate act. A
 * reload refetches the same ledger; a retry with the same key returns the same
 * award.
 */
/**
 * Reuse the key a request already carries for an act. A retry after a lost
 * response must not mint a new UUID: the server treats a new key as a new
 * request even when the natural key would dedupe it, and reusing the key keeps
 * the ledger unambiguous if the first write is still in flight.
 */
export function idempotencyKeyFor(keys: Map<string, string>, passageKey: string): string {
  const existing = keys.get(passageKey);
  if (existing) return existing;
  const created = crypto.randomUUID();
  keys.set(passageKey, created);
  return created;
}

export function useJourneyProgress(journeyId: string | undefined) {
  const [progress, setProgress] = useState<JourneyProgress | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const stopKeys = useRef(new Map<string, string>());
  const answerKeys = useRef(new Map<string, string>());

  function idempotencyKey(keys: Map<string, string>, passageKey: string): string {
    return idempotencyKeyFor(keys, passageKey);
  }

  const refresh = useCallback(async () => {
    if (!journeyId) return null;
    setLoading(true);
    setError(null);
    try {
      const next = await api.journeyProgress(journeyId);
      setProgress(next);
      return next;
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not load journey progress.');
      return null;
    } finally {
      setLoading(false);
    }
  }, [journeyId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const recordStop = useCallback(
    async (passageKey: string) => {
      if (!journeyId) return null;
      const result = await api.journeyStop(journeyId, passageKey, idempotencyKey(stopKeys.current, passageKey));
      setProgress(result.progress);
      return result;
    },
    [journeyId]
  );

  const getCheck = useCallback(
    async (passageKey: string) => {
      if (!journeyId) return null;
      return api.journeyCheck(journeyId, passageKey);
    },
    [journeyId]
  );

  const answerCheck = useCallback(
    async (passageKey: string, answer: string) => {
      if (!journeyId) return null;
      const result = await api.journeyAnswer(journeyId, passageKey, answer, idempotencyKey(answerKeys.current, passageKey));
      setProgress(result.progress);
      return result;
    },
    [journeyId]
  );

  return { progress, loading, error, refresh, recordStop, getCheck, answerCheck };
}

export function useGamificationSummary() {
  const [summary, setSummary] = useState<JourneyProgress | null>(null);
  const [loading, setLoading] = useState(false);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      setSummary(await api.gamificationMe());
    } catch {
      // The progress strip is a convenience; a failed summary must not blank
      // the journey list.
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return { summary, loading, refresh };
}
