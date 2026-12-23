import { describe, expect, it } from 'vitest';
import { idempotencyKeyFor } from './use-journey-progress';

describe('journey idempotency keys', () => {
  it('reuses a key for the same passage on retry', () => {
    const keys = new Map<string, string>();
    const first = idempotencyKeyFor(keys, 'quran:1:1:1');
    const retry = idempotencyKeyFor(keys, 'quran:1:1:1');
    expect(retry).toBe(first);
    expect(keys.size).toBe(1);
  });

  it('uses a separate key for a different passage', () => {
    const keys = new Map<string, string>();
    const first = idempotencyKeyFor(keys, 'quran:1:1:1');
    const second = idempotencyKeyFor(keys, 'torah:Genesis:1:1');
    expect(second).not.toBe(first);
    expect(keys.size).toBe(2);
  });
});
