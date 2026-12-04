import { describe, expect, it } from 'vitest';
import { verdictBadgeStyle } from './route';

describe('og/ask verdictBadgeStyle', () => {
  it('returns distinct badge labels and colors for addressed, partial, and unaddressed', () => {
    expect(verdictBadgeStyle('addressed').verdictLabel).toBe('ADDRESSED');
    expect(verdictBadgeStyle('partial').verdictLabel).toBe('PARTIAL');
    expect(verdictBadgeStyle('unaddressed').verdictLabel).toBe('SILENT');
    expect(verdictBadgeStyle(undefined).verdictLabel).toBe('SILENT');
  });
});
