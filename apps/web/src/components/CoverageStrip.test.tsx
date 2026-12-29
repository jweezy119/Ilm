// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import type { CrossExaminationResponse, Passage, SearchResult } from '@ilm/shared';
import { CoverageStrip } from './CoverageStrip';
import en from '../../messages/en.json';
import he from '../../messages/he.json';
import ar from '../../messages/ar.json';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const passage = (
  book: string,
  source: 'jev' | 'laya' | 'derived',
  score: number,
): SearchResult =>
  ({
    passage: {
      id: `${book}:1:1`,
      passageKey: `${book}:1:1`,
      textId: 'torah',
      book,
      chapter: 1,
      verse: 1,
      originalText: 'Test original',
      translation: 'Test verse',
      metadata: { language: 'en' },
      embeddings: [],
      themes: [],
      crossReferences: [],
    } as unknown as Passage,
    score,
    matchedFields: [],
    highlights: {},
  }) as SearchResult;

const result: CrossExaminationResponse = {
  query: 'Is fasting required?',
  source: 'laya',
  resultsByCorpus: {
    torah: { verdict: 'addressed', source: 'jev', passages: [passage('Torah', 'jev', 0.9)] },
    quran: { verdict: 'partial', source: 'laya', passages: [passage('Quran', 'laya', 0.8)] },
    muslim: { verdict: 'addressed', source: 'jev', passages: [passage('Muslim', 'jev', 0.9)] },
    tao: { verdict: 'partial', source: 'derived', passages: [passage('Tao', 'derived', 0.5)] },
    gita: { verdict: 'unknown', source: 'derived', passages: [passage('Gita', 'derived', 0.3)] },
    bukhari: { verdict: 'unknown', source: 'laya', passages: [passage('Bukhari', 'laya', 0.2)] },
    ot: { verdict: 'unaddressed', passages: [] },
    nt: { verdict: 'unaddressed', passages: [] },
    dhammapada: { verdict: 'addressed', source: 'laya', passages: [passage('Dhammapada', 'laya', 0.8)] },
  },
};

let root: Root | null = null;
let container: HTMLDivElement | null = null;

async function renderStrip(messages: typeof en, locale: string): Promise<HTMLDivElement> {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root!.render(
      <NextIntlClientProvider locale={locale} messages={messages}>
        <CoverageStrip result={result} />
      </NextIntlClientProvider>,
    );
  });
  return container;
}

function button(el: HTMLElement, name: RegExp): HTMLButtonElement {
  const found = [...el.querySelectorAll('button')].find((candidate) => name.test(candidate.textContent ?? ''));
  if (!found) throw new Error(`no button matching ${name}`);
  return found;
}

async function click(el: HTMLElement): Promise<void> {
  await act(async () => {
    el.click();
  });
}

afterEach(async () => {
  await act(async () => root?.unmount());
  container?.remove();
  root = null;
  container = null;
});

describe('CoverageStrip', () => {
  it('summarizes all five non-zero buckets and sums to eleven', async () => {
    const el = await renderStrip(en, 'en');
    expect(el.textContent).toContain('traditions checked');
    expect(el.textContent).toContain('3 addressed');
    expect(el.textContent).toContain('2 partial');
    expect(el.textContent).toContain('2 silent');
    expect(el.textContent).toContain('2 unknown');
    expect(el.textContent).toContain('2 not assessed');
  });

  it('expands details and opens a row with state, reason, provenance and passage count', async () => {
    const el = await renderStrip(en, 'en');
    const toggle = button(el, /show coverage details/i);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    const controlled = toggle.getAttribute('aria-controls');
    if (!controlled) throw new Error('toggle lacks aria-controls');
    expect(controlled).toBe('coverage-strip-details');
    expect(document.getElementById(controlled)?.hasAttribute('hidden')).toBe(true);

    await click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(document.getElementById(controlled)?.hasAttribute('hidden')).toBe(false);

    const row = button(el, /Torah/);
    expect(row.getAttribute('aria-expanded')).toBe('false');
    const rowControlled = row.getAttribute('aria-controls');
    if (!rowControlled) throw new Error('row lacks aria-controls');
    expect(rowControlled).toBe('coverage-row-torah');
    expect(document.getElementById(rowControlled)?.hasAttribute('hidden')).toBe(true);

    row.focus();
    await click(row);
    expect(document.activeElement).toBe(row);
    expect(row.getAttribute('aria-expanded')).toBe('true');
    const detail = document.getElementById(rowControlled);
    expect(detail?.hasAttribute('hidden')).toBe(false);
    expect(detail?.textContent).toContain('judge_decisive');
    expect(detail?.textContent).toContain('jev');
    expect(detail?.textContent).toContain('1 passages');
    expect(detail?.textContent).toContain('Open full brief');
  });

  it('localizes the same strip for Hebrew', async () => {
    const el = await renderStrip(he, 'he');
    expect(el.textContent).toContain('מסורות');
    expect(el.textContent).toContain('לא נבחן');
  });

  it('localizes the same strip for Arabic', async () => {
    const el = await renderStrip(ar, 'ar');
    expect(el.textContent).toContain('تقاليد');
    expect(el.textContent).toContain('غير مُقيَّم');
  });
});
