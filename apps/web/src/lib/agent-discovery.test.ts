import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

describe('agent discovery files', () => {
  it('does not shadow the generated llms.txt or robots.txt with public copies', () => {
    // Next serves public/ before an afterFiles rewrite, and a real file also
    // beats a metadata route. A stale copy here silently wins: the deployed
    // llms.txt claimed eleven corpora and 62,154 passages while the API serves
    // eleven and 62,154, and robots.txt lost the admin/settings/embed rules.
    // They belong in app/robots.ts and the API's /llms.txt.
    expect(existsSync(join(__dirname, '../../public/llms.txt'))).toBe(false);
    expect(existsSync(join(__dirname, '../../public/robots.txt'))).toBe(false);
  });
});
