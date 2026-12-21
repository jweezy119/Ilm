import { readFileSync } from 'node:fs';
import { readRouteSources } from './route-source';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const source = readRouteSources();
const quotaSource = readFileSync(new URL('../src/lib/quotas.ts', import.meta.url), 'utf8');

describe('tts quota', () => {
  it('caps the free upstream independently of the global rate limit', () => {
    const start = source.indexOf("app.get('/api/tts'");
    expect(start, 'tts route is missing').toBeGreaterThan(-1);
    const route = source.slice(start, start + 500);
    // TTS is capped by the per-route anonymous/key quota and the optional
    // Turnstile gate, not by a route-local fastify-rate-limit block.
    expect(route).toContain('apiDailyQuotaPreHandler');
    expect(quotaSource).toContain("'/api/tts'");
    expect(quotaSource).toContain('anonymousMax: 10');
    expect(quotaSource).toContain('apiDailyQuota: true');
  });
});
