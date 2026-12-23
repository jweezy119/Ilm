import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const page = readFileSync(resolve(__dirname, './page.tsx'), 'utf8');
const daily = readFileSync(resolve(__dirname, '../../components/DailyPassage.tsx'), 'utf8');

describe('landing passage of the day', () => {
  it('is statically/ISR rendered and includes the server passage above search', () => {
    expect(page).toContain('export const revalidate = 60');
    expect(page).toContain('<DailyPassage />');
    expect(page.indexOf('<DailyPassage />')).toBeLessThan(page.indexOf('<SearchClient />'));
  });

  it('does not fetch or write storage on the landing view', () => {
    expect(daily).not.toMatch(/fetch\s*\(/);
    expect(daily).not.toMatch(/localStorage|sessionStorage|cookies/);
  });

  it('keeps original script direction and language explicit', () => {
    expect(daily).toContain('lang={passage.originalLanguage}');
    expect(daily).toContain('dir={passage.originalDirection}');
  });

  it('sets the translation to English LTR and exposes source provenance', () => {
    expect(daily).toContain('passage.translationLanguage');
    expect(daily).toContain('passage.translationDirection');
    expect(daily).toContain('passage.sourceUrl');
  });
});
