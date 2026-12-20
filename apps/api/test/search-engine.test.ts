import { describe, expect, it } from 'vitest';
import { selectSearchEngine } from '../src/search/engine';

describe('search engine selection', () => {
  it('prefers the compact pack engine when the corpus is packed, even if postgres was requested', () => {
    expect(selectSearchEngine('postgres', true)).toBe('compact');
    expect(selectSearchEngine(undefined, true)).toBe('compact');
  });

  it('honours the explicit engine outside pack mode', () => {
    expect(selectSearchEngine('postgres', false)).toBe('postgres');
    expect(selectSearchEngine('orama', false)).toBe('orama');
    expect(selectSearchEngine('compact', false)).toBe('compact');
  });
});
