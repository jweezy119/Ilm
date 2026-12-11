import { describe, expect, it } from 'vitest';
import {
  buildQuickJumpItems,
  buildQuickJumpSections,
  getShortcutLabel,
  resolveQuickCitation,
  resolveQuickCommand,
  SECTION_CAP_DEFAULT,
} from './quick-jump';
import { formatCleanQuote } from '@/components/CopyQuoteButton';

describe('resolveQuickCitation', () => {
  it('resolves abbreviated and partial-chapter world tradition references', () => {
    expect(resolveQuickCitation('Gita 2:47')).toMatchObject({
      passageKey: 'gita:bhagavad-gita:2:47',
      label: 'Bhagavad Gita 2:47',
    });
    expect(resolveQuickCitation('BG 2:47')).toMatchObject({
      passageKey: 'gita:bhagavad-gita:2:47',
    });
    expect(resolveQuickCitation('Dhammapada 1:5')).toMatchObject({
      passageKey: 'dhammapada:dhammapada:1:5',
      label: 'Dhammapada 1:5',
    });
    expect(resolveQuickCitation('Dhammapada 10')).toMatchObject({
      passageKey: null,
      href: '/read?text=dhammapada&book=dhammapada&chapter=10',
      label: 'Dhammapada Chapter 10',
    });
    expect(resolveQuickCitation('Tao 56')).toMatchObject({
      passageKey: 'tao:tao-te-ching:56:1',
      label: 'Tao Te Ching Chapter 56',
    });
    expect(resolveQuickCitation('En 10:134')).toMatchObject({
      passageKey: 'enoch:enoch:10:134',
      label: '1 Enoch 10:134',
      href: '/passage/enoch/enoch/10/134',
    });
    expect(resolveQuickCitation('1 En 1:1')).toMatchObject({
      passageKey: 'enoch:enoch:1:1',
    });
  });

  it('resolves Abrahamic and RTL Arabic / Hebrew citations', () => {
    expect(resolveQuickCitation('Quran 2:255')?.passageKey).toBe('quran:2:1:255');
    expect(resolveQuickCitation('John 3:16')?.passageKey).toBe('nt:John:3:16');
    expect(resolveQuickCitation('سورة البقرة ٢:٢٥٥')?.passageKey).toBe('quran:2:1:255');
    expect(resolveQuickCitation('البقرة 2:255')?.passageKey).toBe('quran:2:1:255');
    expect(resolveQuickCitation('בראשית 1:1')?.passageKey).toBe('torah:Genesis:1:1');
    expect(resolveQuickCitation('תהילים 23:1')?.passageKey).toBe('ot:Psalms:23:1');
  });

  it('returns null for blank or non-citation text', () => {
    expect(resolveQuickCitation('')).toBeNull();
    expect(resolveQuickCitation('mercy and compassion')).toBeNull();
  });
});

describe('resolveQuickCommand', () => {
  it('parses > deep-read <scope> "<query>" into a /savant URL', () => {
    const cmds = resolveQuickCommand('> deep-read eastern-enoch "silence"');
    expect(cmds).toHaveLength(1);
    expect(cmds[0]?.href).toBe('/savant?scope=eastern-enoch&q=silence');
  });

  it('lists all 6 Savant scopes when > deep-read has no scope yet', () => {
    const cmds = resolveQuickCommand('> deep-read');
    expect(cmds).toHaveLength(6);
    expect(cmds.some((c) => c.href === '/savant?scope=all-compact')).toBe(true);
  });

  it('parses > verify and > weigh commands', () => {
    expect(resolveQuickCommand('> verify')[0]?.href).toBe('/verify');
    expect(resolveQuickCommand('> weigh forgiveness of enemies')[0]?.href).toBe(
      '/weigh?input=forgiveness%20of%20enemies'
    );
  });
});

describe('buildQuickJumpSections & buildQuickJumpItems', () => {
  it('returns default sections including recent searches, pages, and journeys on empty query', () => {
    const sections = buildQuickJumpSections('', ['mercy', 'light']);
    expect(sections.map((s) => s.id)).toEqual(['recent', 'pages', 'journeys']);
    expect(sections[0]?.items).toHaveLength(2);
    expect(SECTION_CAP_DEFAULT).toBe(5);
  });

  it('surfaces direct passage jump first for citations', () => {
    const items = buildQuickJumpItems('Gita 2:47');
    expect(items[0]?.kind).toBe('passage');
    expect(items[0]?.href).toBe('/passage/gita/bhagavad-gita/2/47');
  });

  it('matches tracked figures including Arabic and Hebrew aliases', () => {
    expect(buildQuickJumpItems('ibrahim').some((i) => i.kind === 'figure' && i.href === '/figure/abraham')).toBe(true);
    expect(buildQuickJumpItems('إبراهيم').some((i) => i.kind === 'figure' && i.href === '/figure/abraham')).toBe(true);
    expect(buildQuickJumpItems('משה').some((i) => i.kind === 'figure' && i.href === '/figure/moses')).toBe(true);
  });

  it('always offers Cross-Examine (/ask), Search (/), and Deep Read (/savant) actions for free-text queries', () => {
    const items = buildQuickJumpItems('forgiveness');
    expect(items.some((i) => i.kind === 'ask' && i.href === '/ask?q=forgiveness')).toBe(true);
    expect(items.some((i) => i.kind === 'search' && i.href === '/?q=forgiveness')).toBe(true);
    expect(items.some((i) => i.kind === 'command' && i.href.startsWith('/savant?'))).toBe(true);
  });
});

describe('getShortcutLabel', () => {
  it('returns ⌘K on Mac/iOS and Ctrl+K on Windows/Linux', () => {
    expect(getShortcutLabel('MacIntel')).toBe('⌘K');
    expect(getShortcutLabel('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)')).toBe('⌘K');
    expect(getShortcutLabel('Win32')).toBe('Ctrl+K');
    expect(getShortcutLabel('Linux x86_64')).toBe('Ctrl+K');
  });
});

describe('formatCleanQuote', () => {
  it('formats a clean quote with reference and canonical passage URL', () => {
    const out = formatCleanQuote(
      {
        passageKey: 'gita:bhagavad-gita:2:47',
        book: 'Bhagavad Gita',
        chapter: 2,
        verse: 47,
        translation: '  You have a right to action alone, never to its fruits.  ',
      },
      'https://ilm-web.fly.dev',
      'en'
    );
    expect(out).toBe(
      '“You have a right to action alone, never to its fruits.” — Bhagavad Gita 2:47\nhttps://ilm-web.fly.dev/en/passage/gita/bhagavad-gita/2/47'
    );
  });
});
