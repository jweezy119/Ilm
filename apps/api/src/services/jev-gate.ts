/**
 * One global semaphore in front of every hosted Jev call.
 *
 * A per-process semaphore would become six queues per machine as soon as there
 * were two machines, and each machine would call the provider concurrently.
 * The current deployment is one machine, so an in-process gate is sufficient;
 * scaling past that needs Redis/Postgres (documented at the call site).
 *
 * API-key traffic is queued ahead of anonymous traffic. There is no preemption:
 * a key waits for a running anonymous call to finish, but a key is never put
 * behind a growing anonymous queue. If the wait cap is hit, the caller gets
 * 429 instead of holding a request open for the whole provider timeout.
 */

import { recordJevBusy, recordJevQueueWait } from './jev-metrics';

export const JEV_DEFAULT_CONCURRENCY = 6;
export const JEV_DEFAULT_WAIT_MS = 1500;
export const JEV_DEFAULT_QUEUE = 100;

export class JevBusyError extends Error {
  readonly statusCode = 429;
  readonly code = 'JEV_BUSY';
  readonly retryAfterSeconds = 1;

  constructor(message = 'Jev is busy; retry shortly') {
    super(message);
    this.name = 'JevBusyError';
  }
}

type Priority = 'key' | 'anon';

interface Waiting {
  priority: Priority;
  resolve: (release: () => void) => void;
  reject: (error: Error) => void;
  timer?: NodeJS.Timeout;
}

interface Slot {
  release: () => void;
}

const capacity = Math.max(1, Number(process.env.JEV_MAX_CONCURRENCY ?? JEV_DEFAULT_CONCURRENCY) || 1);
const maxWaitMs = Math.max(0, Number(process.env.JEV_MAX_WAIT_MS ?? JEV_DEFAULT_WAIT_MS) || 0);
const maxQueue = Math.max(1, Number(process.env.JEV_MAX_QUEUE ?? JEV_DEFAULT_QUEUE) || 1);

let active = 0;
const waiting: Waiting[] = [];

function dispatch(): void {
  while (active < capacity && waiting.length > 0) {
    // Keys first; among equal priority, FIFO preserves fairness per class.
    const index = waiting.findIndex((entry) => entry.priority === 'key');
    const entry = index >= 0 ? waiting[index]! : waiting.shift()!;
    if (index >= 0) waiting.splice(index, 1);

    if (entry.timer) {
      clearTimeout(entry.timer);
      entry.timer = undefined;
    }

    active += 1;
    let released = false;
    const release = (): void => {
      if (released) return;
      released = true;
      active -= 1;
      dispatch();
    };
    entry.resolve(release);
  }
}

function enqueue(entry: Waiting): void {
  if (waiting.length >= maxQueue) {
    recordJevBusy();
    entry.reject(new JevBusyError('Jev queue is full; retry shortly'));
    return;
  }
  waiting.push(entry);
  dispatch();
}

/**
 * Wait for a Jev slot. Resolves with a release function; the caller must call
 * it exactly once, usually in `finally`.
 */
export function acquireJev(options: { priority?: Priority; timeoutMs?: number } = {}): Promise<() => void> {
  const priority: Priority = options.priority ?? 'anon';
  const timeoutMs = options.timeoutMs ?? maxWaitMs;

  return new Promise<() => void>((resolve, reject) => {
    const entry: Waiting = { priority, resolve, reject };
    if (timeoutMs <= 0) {
      if (active < capacity) {
        active += 1;
        let released = false;
        entry.resolve(() => {
          if (released) return;
          released = true;
          active -= 1;
          dispatch();
        });
        return;
      }
      recordJevBusy();
      reject(new JevBusyError());
      return;
    }

    entry.timer = setTimeout(() => {
      const index = waiting.indexOf(entry);
      if (index >= 0) waiting.splice(index, 1);
      recordJevBusy();
      reject(new JevBusyError());
    }, timeoutMs);
    // Do not keep a short-lived request from holding the process open.
    entry.timer.unref?.();
    enqueue(entry);
  });
}

/** Non-blocking check used by route guards; releases immediately when free. */
export function tryAcquireJev(options: { priority?: Priority } = {}): (() => void) | null {
  if (active >= capacity) {
    recordJevBusy();
    return null;
  }
  active += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    active -= 1;
    dispatch();
  };
}

export function releaseJev(release: (() => void) | null | undefined): void {
  release?.();
}

export function getJevGateStatus() {
  return { capacity, active, waiting: waiting.length, maxWaitMs, maxQueue };
}
