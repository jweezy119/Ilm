import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { AuditResultSkeleton, SavantResultSkeleton, SearchResultSkeleton } from './Skeletons';

describe('Dimension-matched Skeletons', () => {
  it('renders SavantResultSkeleton with aria-busy and stable structure', () => {
    const html = renderToStaticMarkup(<SavantResultSkeleton label="Reading entire canon…" />);
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain('aria-label="Reading entire canon…"');
    expect(html).toContain('skeleton-shimmer');
    expect(html).toMatchSnapshot();
  });

  it('renders SearchResultSkeleton with aria-busy and stable structure', () => {
    const html = renderToStaticMarkup(<SearchResultSkeleton label="Searching…" />);
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain('aria-label="Searching…"');
    expect(html).toContain('skeleton-shimmer');
    expect(html).toMatchSnapshot();
  });

  it('renders AuditResultSkeleton with aria-busy and stable structure', () => {
    const html = renderToStaticMarkup(<AuditResultSkeleton label="Auditing scripture citations…" />);
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain('aria-label="Auditing scripture citations…"');
    expect(html).toContain('skeleton-shimmer');
    expect(html).toMatchSnapshot();
  });
});
