import type { FastifyReply, FastifyRequest } from 'fastify';
import { getJevPriority } from './jev-context';
import { JevBusyError, tryAcquireJev } from '../services/jev-gate';

/** Pre-handler for expensive routes: fail fast before a provider call. */
export async function jevGuard(request: FastifyRequest, reply: FastifyReply): Promise<void> {
  const release = tryAcquireJev({ priority: getJevPriority() });
  if (!release) {
    const error = new JevBusyError();
    reply.header('Retry-After', String(error.retryAfterSeconds));
    reply.code(429).send({
      success: false,
      error: {
        code: error.code,
        message: error.message,
        details: { retryAfterSeconds: error.retryAfterSeconds },
      },
    });
    return;
  }
  // Released immediately: this only proves a slot exists at admission. The
  // judge itself acquires the real slot for the duration of the provider call.
  release();
}
