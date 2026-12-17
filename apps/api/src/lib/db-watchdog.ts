/**
 * Keeps a single-process API alive when PostgreSQL stops responding.
 *
 * A hung database can leave the HTTP server alive but useless: /health still
 * answers because it is liveness-only, and Fly does not restart a process that
 * has not exited. The watchdog probes the database periodically and exits
 * non-zero after enough consecutive failures so Fly's restart policy can bring
 * the machine back with a fresh pool.
 */

export type DbWatchdogLogger = {
  error?: (message: string, ...args: unknown[]) => void;
  info?: (message: string, ...args: unknown[]) => void;
  warn?: (message: string, ...args: unknown[]) => void;
};

export type DbWatchdogOptions = {
  /** Must resolve when the database is reachable; rejects or times out otherwise. */
  check: () => Promise<unknown>;
  intervalMs?: number;
  failuresRequired?: number;
  timeoutMs?: number;
  logger?: DbWatchdogLogger;
  /** Called once the failure threshold is reached. The process should exit. */
  onExhausted?: (error: unknown) => void;
};

/**
 * Starts a periodic database probe. Returns the interval handle so callers can
 * stop it (for example in tests or a shutdown path).
 */
export function startDbWatchdog(
  options: DbWatchdogOptions,
): ReturnType<typeof setInterval> {
  const intervalMs = options.intervalMs ?? 30_000;
  const failuresRequired = options.failuresRequired ?? 5;
  const timeoutMs = options.timeoutMs ?? 3_000;
  const logger = options.logger ?? console;

  if (!Number.isFinite(intervalMs) || intervalMs <= 0) {
    throw new RangeError('intervalMs must be a positive number');
  }
  if (!Number.isFinite(failuresRequired) || failuresRequired < 1) {
    throw new RangeError('failuresRequired must be at least 1');
  }
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    throw new RangeError('timeoutMs must be a positive number');
  }

  let failures = 0;
  let exhausted = false;
  let timer: ReturnType<typeof setInterval> | null = null;

  const runCheck = async (): Promise<void> => {
    if (exhausted) return;

    let timeout: ReturnType<typeof setTimeout> | null = null;
    try {
      await Promise.race([
        Promise.resolve().then(() => options.check()),
        new Promise<never>((_, reject) => {
          timeout = setTimeout(
            () => reject(new Error(`database check timed out after ${timeoutMs}ms`)),
            timeoutMs,
          );
        }),
      ]);

      if (failures > 0) {
        logger.warn?.(`db watchdog recovered after ${failures} failure(s)`);
      }
      failures = 0;
    } catch (error) {
      failures += 1;
      logger.error?.('db watchdog check failed', {
        failures,
        failuresRequired,
        error,
      });

      if (failures >= failuresRequired) {
        exhausted = true;
        if (timer) clearInterval(timer);
        logger.error?.('db watchdog exhausted; exiting for restart', {
          failures,
          failuresRequired,
          error,
        });
        options.onExhausted?.(error);
      }
    } finally {
      if (timeout) clearTimeout(timeout);
    }
  };

  const interval = setInterval(() => {
    void runCheck();
  }, intervalMs);
  interval.unref?.();
  timer = interval;

  logger.info?.('db watchdog started');
  return interval;
}