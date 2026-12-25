import type { FastifyReply, FastifyRequest } from 'fastify';
import { ZodError } from 'zod';
import { HttpError } from './errors';
import { JevBusyError } from '../services/jev-gate';

/**
 * The API's single error boundary. Kept out of the entrypoint so the 429
 * admission path and its `Retry-After` header can be tested without booting
 * the full API (and its migrations/index warm-up).
 */
export function httpErrorHandler(
  rawError: unknown,
  request: FastifyRequest,
  reply: FastifyReply
): FastifyReply {
  if (rawError instanceof HttpError) {
    return reply.status(rawError.statusCode).send({
      success: false,
      error: {
        code: rawError.code,
        message: rawError.message,
        ...(rawError.details ? { details: rawError.details } : {}),
      },
    });
  }

  if (rawError instanceof ZodError) {
    return reply.status(400).send({
      success: false,
      error: { code: 'VALIDATION_ERROR', message: 'Request failed validation', details: rawError.flatten() },
    });
  }

  const error = rawError as { validation?: unknown; statusCode?: number; code?: string; message?: string };

  if (error.validation) {
    return reply.status(400).send({
      success: false,
      error: { code: 'VALIDATION_ERROR', message: error.message, details: error.validation },
    });
  }

  const output = error as {
    statusCode?: number;
    output?: { statusCode?: number; payload?: { error?: { code?: string } } };
    code?: string;
    message?: string;
  };
  const body = error as { success?: boolean; error?: { code?: string; details?: unknown }; message?: string };
  const isRateLimited =
    output.code === 'RATE_LIMITED' ||
    output.code === 'FASTIFY_RATE_LIMIT' ||
    output.output?.payload?.error?.code === 'RATE_LIMITED' ||
    body.error?.code === 'RATE_LIMITED' ||
    /too many requests/i.test(output.message ?? '');
  const status = isRateLimited
    ? 429
    : typeof error.statusCode === 'number'
      ? error.statusCode
      : typeof output.output?.statusCode === 'number'
        ? output.output.statusCode
        : 500;
  if (status === 429) {
    reply.header('Retry-After', String(error instanceof JevBusyError ? error.retryAfterSeconds : 60));
  }
  if (status >= 500) request.log.error({ err: error }, 'request failed');

  return reply.status(status).send({
    success: false,
    error: {
      code: status === 429 ? 'RATE_LIMITED' : status >= 500 ? 'INTERNAL_ERROR' : (output.code ?? 'ERROR'),
      message:
        status === 429
          ? 'Too many requests. Retry shortly.'
          : status >= 500 && process.env.NODE_ENV === 'production'
            ? 'Something went wrong'
            : output.message ?? 'Request failed',
    },
  });
}