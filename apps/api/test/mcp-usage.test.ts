import { describe, expect, it } from 'vitest';
import { quotaAllows } from '../src/services/mcp-usage';

describe('quotaAllows', () => {
  it('allows calls below the limit', () => {
    expect(quotaAllows(0, 100)).toBe(true);
    expect(quotaAllows(99, 100)).toBe(true);
  });

  it('stops at the limit', () => {
    expect(quotaAllows(100, 100)).toBe(false);
    expect(quotaAllows(101, 100)).toBe(false);
  });

  it('treats zero (or negative) as unlimited', () => {
    expect(quotaAllows(10_000_000, 0)).toBe(true);
    expect(quotaAllows(10_000_000, -1)).toBe(true);
  });
});
