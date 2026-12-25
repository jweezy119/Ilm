import Fastify, { type FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import { httpErrorHandler } from '../src/lib/http-error';
import { JevBusyError } from '../src/services/jev-gate';

const apps: FastifyInstance[] = [];

afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
});

describe('HTTP error boundary', () => {
  it('turns JevBusyError into 429 with Retry-After: 1 and a machine-readable code', async () => {
    const app = Fastify();
    apps.push(app);
    app.setErrorHandler(httpErrorHandler);
    app.get('/busy', async () => {
      throw new JevBusyError();
    });

    const response = await app.inject({ method: 'GET', url: '/busy' });
    const body = response.json() as { success: boolean; error: { code: string; message: string } };

    expect(response.statusCode).toBe(429);
    expect(response.headers['retry-after']).toBe('1');
    expect(body.success).toBe(false);
    expect(body.error.code).toBe('RATE_LIMITED');
    expect(body.error.message).toContain('Retry shortly');
  });

  it('keeps non-busy 429s at 60 seconds', async () => {
    const app = Fastify();
    apps.push(app);
    app.setErrorHandler(httpErrorHandler);
    app.get('/limited', async () => {
      throw Object.assign(new Error('too many requests'), { statusCode: 429, code: 'RATE_LIMITED' });
    });

    const response = await app.inject({ method: 'GET', url: '/limited' });
    expect(response.statusCode).toBe(429);
    expect(response.headers['retry-after']).toBe('60');
  });
});