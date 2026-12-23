import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('next-intl/server', () => ({
  getLocale: async () => 'en',
  getTranslations: async () => (key: string) => key,
}));

import { DailyPassage } from './DailyPassage';

describe('DailyPassage rendering', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders original script direction and English translation direction explicitly', async () => {
    // Walk several UTC days so the test covers both a manifest entry with an
    // original script and one that is already English.
    let html = '';
    for (let day = 0; day < 21; day += 1) {
      vi.setSystemTime(new Date(Date.UTC(2026, 0, 1, 12, 0, 0) + day * 86_400_000));
      html += renderToStaticMarkup(await DailyPassage());
    }
    expect(html).toContain('lang="ar"');
    expect(html).toContain('dir="rtl"');
    expect(html).toContain('lang="en"');
    expect(html).toContain('dir="ltr"');
    expect(html).toContain('passageOfDayLabel');
  });
});
