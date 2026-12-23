// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { DiscoveryCheck, JourneyGraph, JourneyProgress } from '@ilm/shared';

const h = vi.hoisted(() => ({
  getCheck: vi.fn(),
  answerCheck: vi.fn(),
  recordStop: vi.fn(),
  refresh: vi.fn(),
  saveNote: vi.fn(),
  progress: {
    journeyId: 'test',
    totalStops: 2,
    stops: 0,
    checks: 0,
    takeaways: 0,
    completedJourneys: 0,
    xp: 0,
    daysVisited: 1,
    daysVisitedThisWeek: 1,
    activeDays: ['2026-12-22'],
    checkedPassages: [] as string[],
    completedPassages: [] as string[],
    badges: [] as string[],
    caps: {
      stop: { cap: 150, awarded: 0 },
      discoveryCheck: { cap: 150, awarded: 0 },
      takeawayNote: { cap: 150, awarded: 0 },
      completeJourney: { cap: 150, awarded: 0 },
    },
  } as JourneyProgress,
}));

vi.mock('@/lib/use-journey-progress', () => ({
  useJourneyProgress: () => ({
    progress: h.progress,
    recordStop: h.recordStop,
    getCheck: h.getCheck,
    answerCheck: h.answerCheck,
    refresh: h.refresh,
  }),
}));
vi.mock('@/store', () => ({
  useGamificationStore: (selector: (s: { gamifiedMode: boolean; xp: number }) => unknown) =>
    selector({ gamifiedMode: true, xp: 0 }),
}));
vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a>,
}));
vi.mock('next-intl', () => ({
  useTranslations: () => (key: string, vars?: Record<string, unknown>) =>
    vars ? `${key}: ${JSON.stringify(vars)}` : key,
}));
vi.mock('@/components/SourceBadge', () => ({
  SourceBadge: ({ source }: { source: string }) => <span data-testid="source">{source}</span>,
}));
vi.mock('@/components/LexiconPanel', () => ({
  LookupableText: ({ children }: { children: React.ReactNode }) => <span>{children}</span>,
}));
vi.mock('@/components/PassageContextDrawer', () => ({
  PassageContextDrawer: () => null,
}));

import { JourneyWalkMode } from './JourneyWalkMode';

const globalWithAct = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
globalWithAct.IS_REACT_ACT_ENVIRONMENT = true;

const graph: JourneyGraph = {
  journey: {
    id: 'test',
    name: 'Test Thread',
    description: null,
    nodeCount: 2,
    corpora: ['quran', 'torah'],
    nodeKeys: ['quran:1:1:1', 'torah:Genesis:1:1'],
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  nodes: [
    {
      passageKey: 'quran:1:1:1',
      textId: 'quran',
      book: 'Al-Fatihah',
      chapter: 1,
      verse: 1,
      position: 0,
      note: null,
      preview: 'In the name of Allah, the Entirely Merciful.',
      originalText: 'بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ',
      language: 'arabic',
      missing: false,
    },
    {
      passageKey: 'torah:Genesis:1:1',
      textId: 'torah',
      book: 'Genesis',
      chapter: 1,
      verse: 1,
      position: 1,
      note: null,
      preview: 'In the beginning God created the heavens and the earth.',
      originalText: 'בְּרֵאשִׁית',
      language: 'hebrew',
      missing: false,
    },
  ],
  edges: [
    {
      from: 'quran:1:1:1',
      to: 'torah:Genesis:1:1',
      kind: 'shared-theme',
      strength: 0.8,
      provenance: 'derived',
      theme: 'creation',
    },
  ],
  suggested: [],
};

const check: DiscoveryCheck = {
  kind: 'corpus_source',
  passageKey: 'quran:1:1:1',
  options: [
    { id: 'quran', value: 'quran' },
    { id: 'torah', value: 'torah' },
    { id: 'nt', value: 'nt' },
  ],
};

describe('JourneyWalkMode', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    h.getCheck.mockReset();
    h.answerCheck.mockReset();
    h.recordStop.mockReset();
    h.refresh.mockReset();
    h.saveNote.mockReset();
    h.recordStop.mockResolvedValue({ xpGained: 10, duplicate: false });
    h.refresh.mockResolvedValue(h.progress);
    h.saveNote.mockResolvedValue(undefined);
    h.getCheck.mockResolvedValue(check);
    h.answerCheck.mockResolvedValue({ correct: true, reveal: { targetTextId: 'quran' }, xpGained: 15 });
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it('loads the server check, accepts a known answer, and announces the result politely', async () => {
    await act(async () => {
      root.render(
        <JourneyWalkMode
          graph={graph}
          onPlayFromNode={vi.fn()}
          onSaveNote={vi.fn(async () => {})}
          onAddSuggested={vi.fn(async () => {})}
          onOpenGraph={vi.fn()}
          onCompareJourney={vi.fn()}
          onOpenShare={vi.fn()}
        />
      );
    });
    await act(async () => {
      await Promise.resolve();
    });

    expect(h.getCheck).toHaveBeenCalledWith('quran:1:1:1');
    const quranButton = [...container.querySelectorAll('button')].find((button) =>
      /Quran|quran/i.test(button.textContent ?? '')
    );
    expect(quranButton).toBeTruthy();

    await act(async () => {
      quranButton?.click();
    });
    await act(async () => {
      await Promise.resolve();
    });

    expect(h.answerCheck).toHaveBeenCalledWith('quran:1:1:1', 'quran');
    const liveText = [...container.querySelectorAll('[aria-live="polite"]')]
      .map((node) => node.textContent ?? '')
      .join('\n');
    expect(liveText).toContain('checkCorrect');
  });

  it('records the current stop before advancing and renders the takeaway for the active node', async () => {
    await act(async () => {
      root.render(
        <JourneyWalkMode
          graph={graph}
          onPlayFromNode={vi.fn()}
          onSaveNote={vi.fn(async () => {})}
          onAddSuggested={vi.fn(async () => {})}
          onOpenGraph={vi.fn()}
          onCompareJourney={vi.fn()}
          onOpenShare={vi.fn()}
        />
      );
    });
    await act(async () => {
      await Promise.resolve();
    });

    const note = container.querySelector('#walk-takeaway-note') as HTMLTextAreaElement | null;
    expect(note).toBeTruthy();

    await act(async () => {
      [...container.querySelectorAll('button')].find((button) => /walkNext/i.test(button.textContent ?? ''))?.click();
    });
    expect(h.recordStop).toHaveBeenCalledWith('quran:1:1:1');
  });
});
