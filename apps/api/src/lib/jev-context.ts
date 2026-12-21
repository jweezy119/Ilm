/**
 * Per-request Jev scheduling priority.
 *
 * The semaphore needs to know whether the caller is a licensed API client when
 * it queues. AsyncLocalStorage carries that from the request hook through the
 * service call without threading a context object through every function.
 */
import { AsyncLocalStorage } from 'node:async_hooks';

export type JevPriority = 'key' | 'anon';

interface JevContext {
  priority: JevPriority;
}

const storage = new AsyncLocalStorage<JevContext>();

export function runWithJevPriority<T>(priority: JevPriority, fn: () => T): T {
  return storage.run({ priority }, fn);
}

export function getJevPriority(): JevPriority {
  return storage.getStore()?.priority ?? 'anon';
}

/** Set the priority for the rest of this request's async continuations. */
export function enterJevPriority(priority: JevPriority): void {
  storage.enterWith({ priority });
}
