/**
 * Report one aggregate product event.
 *
 * Fire-and-forget by design: measuring an interaction must never delay it or
 * break it, so failures are swallowed and the request is kept alive across a
 * navigation. The API accepts a closed set of names and stores a count per day;
 * no query text, passage or identifier is sent.
 */
export function track(event: string): void {
  if (typeof window === 'undefined') return;
  try {
    void fetch('/api/events', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ event }),
      keepalive: true,
    }).catch(() => undefined);
  } catch {
    // Telemetry must never break the page.
  }
}
