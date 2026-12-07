import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Missing message keys are a runtime failure on one locale only, which is the
 * kind of bug nobody sees until an Arabic reader opens the page. English is the
 * source of truth; every other catalog must carry all of its keys.
 */
const read = (locale: string) =>
  JSON.parse(readFileSync(join(__dirname, '..', '..', 'messages', `${locale}.json`), 'utf8')) as unknown;

const flatten = (value: unknown, prefix = ''): string[] => {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return [prefix];
  return Object.entries(value as Record<string, unknown>).flatMap(([key, child]) =>
    flatten(child, prefix ? `${prefix}.${key}` : key)
  );
};

describe('message catalogs', () => {
  const english = flatten(read('en')).sort();

  for (const locale of ['ar', 'he']) {
    it(`${locale} has every English key`, () => {
      const present = new Set(flatten(read(locale)));
      expect(english.filter((key) => !present.has(key))).toEqual([]);
    });
  }
});
