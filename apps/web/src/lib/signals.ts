/**
 * Fire-and-forget anonymized study-signal beacons for Ilm's Zero-Prose Central Brain.
 *
 * Sends ONLY `{ query, passageKey, action }` — zero user IDs, zero cookies,
 * zero session IDs. Never throws and never blocks navigation.
 */

import { recordLocalSignal } from './local-signals';

export type QuerySignalAction = 'click' | 'save' | 'compare';

export function sendQuerySignal(
  query: string | undefined | null,
  passageKey: string | undefined | null,
  action: QuerySignalAction
): void {
  if (typeof window === 'undefined') return;
  const q = (query ?? '').trim();
  const key = (passageKey ?? '').trim();
  if (q.length < 2 || !key) return;

  // Phase 3.2: same tap also feeds the private on-device preference store.
  // It never leaves the device and is not part of the beacon payload.
  recordLocalSignal(q, key, action);

  const payload = JSON.stringify({ query: q, passageKey: key, action });
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
      const blob = new Blob([payload], { type: 'application/json' });
      if (navigator.sendBeacon('/api/signals/interaction', blob)) {
        return;
      }
    }
    void fetch('/api/signals/interaction', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: payload,
      keepalive: true,
    }).catch(() => {});
  } catch {
    // Non-blocking best-effort beacon.
  }
}
