import { describe, expect, it } from 'vitest';
import { WEB_EVENTS, isWebEvent } from '../src/lib/product-events';

describe('isWebEvent', () => {
  it('accepts every name in the closed set', () => {
    for (const event of WEB_EVENTS) expect(isWebEvent(event)).toBe(true);
  });

  it('rejects anything else, so the public counter cannot be filled with noise', () => {
    expect(isWebEvent('search-with-query')).toBe(false);
    expect(isWebEvent('')).toBe(false);
    expect(isWebEvent('__proto__')).toBe(false);
  });
});
