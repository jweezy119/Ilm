/**
 * Idempotent Wave 1 World Traditions Ingestor:
 *   1. Bhagavad Gita (Hinduism — Sanskrit Devanagari + 3 English translations)
 *   2. Dhammapada (Buddhism — Pali + Bhikkhu Sujato CC0 English via SuttaCentral)
 *   3. Tao Te Ching (Taoism — James Legge 1891 public domain via Standard Ebooks)
 *
 * Every write upserts on `passageKey`, so re-running after any interruption is safe.
 *
 * Usage:
 *   npm run ingest-world-texts -w @ilm/api
 *   npm run ingest-world-texts -w @ilm/api -- --only gita
 *   npm run ingest-world-texts -w @ilm/api -- --only dhammapada
 *   npm run ingest-world-texts -w @ilm/api -- --only tao
 */

import { TEXT_METADATA } from '@ilm/shared';
import { loadLocalEnv } from '../src/lib/env';
import { upsertBook, upsertPassage, prisma } from '../src/services/passage';
import { invalidateCorpusCache } from '../src/lib/corpus-cache';

loadLocalEnv();

const DHAMMAPADA_CHAPTERS: Array<{ chapter: number; slug: string; name: string }> = [
  { chapter: 1, slug: 'dhp1-20', name: 'Yamakavagga (Pairs)' },
  { chapter: 2, slug: 'dhp21-32', name: 'Appamādavagga (Heedfulness)' },
  { chapter: 3, slug: 'dhp33-43', name: 'Cittavagga (The Mind)' },
  { chapter: 4, slug: 'dhp44-59', name: 'Pupphavagga (Flowers)' },
  { chapter: 5, slug: 'dhp60-75', name: 'Bālavagga (Fools)' },
  { chapter: 6, slug: 'dhp76-89', name: 'Paṇḍitavagga (The Wise)' },
  { chapter: 7, slug: 'dhp90-99', name: 'Arahantavagga (The Perfected)' },
  { chapter: 8, slug: 'dhp100-115', name: 'Sahassavagga (Thousands)' },
  { chapter: 9, slug: 'dhp116-128', name: 'Pāpavagga (Evil)' },
  { chapter: 10, slug: 'dhp129-145', name: 'Daṇḍavagga (Violence)' },
  { chapter: 11, slug: 'dhp146-156', name: 'Jarāvagga (Old Age)' },
  { chapter: 12, slug: 'dhp157-166', name: 'Attavagga (The Self)' },
  { chapter: 13, slug: 'dhp167-178', name: 'Lokavagga (The World)' },
  { chapter: 14, slug: 'dhp179-196', name: 'Buddhavagga (The Awakened)' },
  { chapter: 15, slug: 'dhp197-208', name: 'Sukhavagga (Happiness)' },
  { chapter: 16, slug: 'dhp209-220', name: 'Piyavagga (Affection)' },
  { chapter: 17, slug: 'dhp221-234', name: 'Kodhavagga (Anger)' },
  { chapter: 18, slug: 'dhp235-255', name: 'Malavagga (Impurity)' },
  { chapter: 19, slug: 'dhp256-272', name: 'Dhammaṭṭhavagga (The Just)' },
  { chapter: 20, slug: 'dhp273-289', name: 'Maggavagga (The Path)' },
  { chapter: 21, slug: 'dhp290-305', name: 'Pakiṇṇakavagga (Miscellaneous)' },
  { chapter: 22, slug: 'dhp306-319', name: 'Nirayavagga (Hell)' },
  { chapter: 23, slug: 'dhp320-333', name: 'Nāgavagga (The Elephant)' },
  { chapter: 24, slug: 'dhp334-359', name: 'Taṇhāvagga (Craving)' },
  { chapter: 25, slug: 'dhp360-382', name: 'Bhikkhuvagga (Mendicants)' },
  { chapter: 26, slug: 'dhp383-423', name: 'Brāhmaṇavagga (Brahmins)' },
];

async function ensureTextRow(textId: 'gita' | 'dhammapada' | 'tao') {
  const meta = TEXT_METADATA[textId];
  await prisma.text.upsert({
    where: { textId },
    create: {
      textId,
      name: meta.name,
      originalLang: meta.originalLanguage,
      direction: meta.direction,
      bookCount: meta.bookCount,
      verseCount: 0,
    },
    update: {
      name: meta.name,
      originalLang: meta.originalLanguage,
      direction: meta.direction,
    },
  });
}

function cleanText(raw: string): string {
  return raw
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

async function ingestGita(): Promise<number> {
  console.log('\n🪷 Bhagavad Gita (Sanskrit Devanagari + 3 English translations)');
  await ensureTextRow('gita');

  const [versesRes, transRes] = await Promise.all([
    fetch('https://raw.githubusercontent.com/gita/gita/main/data/verse.json'),
    fetch('https://raw.githubusercontent.com/gita/gita/main/data/translation.json'),
  ]);
  if (!versesRes.ok || !transRes.ok) {
    throw new Error(`Failed to fetch Gita data: ${versesRes.status}/${transRes.status}`);
  }

  const verses = (await versesRes.json()) as Array<{
    id: number;
    chapter_number: number;
    verse_number: number;
    text: string;
  }>;
  const translations = (await transRes.json()) as Array<{
    verse_id: number;
    author_id: number;
    authorName: string;
    lang: string;
    description: string;
  }>;

  const transByVerse = new Map<number, Array<{ authorId: number; name: string; text: string }>>();
  for (const t of translations) {
    if (t.lang !== 'english') continue;
    if (![16, 21, 18].includes(t.author_id)) continue;
    const cleaned = cleanText(t.description.replace(/^\d+\.\d+\s*/, ''));
    if (!cleaned) continue;
    const list = transByVerse.get(t.verse_id) ?? [];
    list.push({ authorId: t.author_id, name: t.authorName, text: cleaned });
    transByVerse.set(t.verse_id, list);
  }

  // Ensure book exists first
  await upsertBook({
    textId: 'gita',
    bookId: 'bhagavad-gita',
    name: 'Bhagavad Gita',
    chapterCount: 18,
    verseCount: verses.length,
    order: 1,
    testament: 'dharmic',
    category: 'smriti',
  });

  let order = 0;
  let written = 0;
  for (const v of verses) {
    const trList = (transByVerse.get(v.id) ?? []).sort((a, b) => {
      const rank = (id: number) => (id === 16 ? 0 : id === 21 ? 1 : 2);
      return rank(a.authorId) - rank(b.authorId);
    });
    const primary = trList[0];
    if (!primary) continue;

    await upsertPassage({
      passageKey: `gita:bhagavad-gita:${v.chapter_number}:${v.verse_number}`,
      textId: 'gita',
      bookSlug: 'bhagavad-gita',
      chapter: v.chapter_number,
      verse: v.verse_number,
      originalText: v.text.replace(/\s+/g, ' ').trim(),
      translation: primary.text,
      translations: trList.map((t, idx) => ({
        name: t.name,
        text: t.text,
        isPrimary: idx === 0,
      })),
      language: 'sanskrit',
      verseOrder: ++order,
    });
    written += 1;
  }

  await prisma.text.update({
    where: { textId: 'gita' },
    data: { verseCount: written, bookCount: 1 },
  });
  console.log(`  ✓ Bhagavad Gita: ${written} verses ingested`);
  return written;
}

async function ingestDhammapada(): Promise<number> {
  console.log('\n☸️  Dhammapada (Pali + Bhikkhu Sujato CC0 English)');
  await ensureTextRow('dhammapada');

  await upsertBook({
    textId: 'dhammapada',
    bookId: 'dhammapada',
    name: 'Dhammapada',
    chapterCount: DHAMMAPADA_CHAPTERS.length,
    verseCount: 423,
    order: 1,
    testament: 'dharmic',
    category: 'khuddaka-nikaya',
  });

  let order = 0;
  let written = 0;

  for (const ch of DHAMMAPADA_CHAPTERS) {
    const res = await fetch(`https://suttacentral.net/api/bilarasuttas/${ch.slug}/sujato`);
    if (!res.ok) {
      console.warn(`  ! Skipping ${ch.slug} (HTTP ${res.status})`);
      continue;
    }
    const payload = (await res.json()) as {
      root_text?: Record<string, string>;
      translation_text?: Record<string, string>;
    };
    const root = payload.root_text ?? {};
    const trans = payload.translation_text ?? {};

    // Group segments by verse number (`dhp123:1`, `dhp123:2`, ...)
    const grouped = new Map<number, { pali: string[]; en: string[] }>();
    const allKeys = new Set([...Object.keys(root), ...Object.keys(trans)]);
    for (const segKey of allKeys) {
      const m = /^dhp(\d+):(\d+(?:\.\d+)?)$/.exec(segKey);
      if (!m) continue;
      const verseNum = Number(m[1]);
      const segNum = m[2];
      if (segNum.startsWith('0.')) continue; // header / title line
      const entry = grouped.get(verseNum) ?? { pali: [], en: [] };
      if (root[segKey]?.trim()) entry.pali.push(root[segKey].trim());
      if (trans[segKey]?.trim()) entry.en.push(trans[segKey].trim());
      grouped.set(verseNum, entry);
    }

    const sortedVerses = [...grouped.entries()].sort((a, b) => a[0] - b[0]);
    for (const [verseNum, lines] of sortedVerses) {
      const enText = cleanText(lines.en.join(' '));
      const paliText = cleanText(lines.pali.join(' '));
      if (!enText) continue;

      await upsertPassage({
        passageKey: `dhammapada:dhammapada:${ch.chapter}:${verseNum}`,
        textId: 'dhammapada',
        bookSlug: 'dhammapada',
        chapter: ch.chapter,
        verse: verseNum,
        originalText: paliText,
        translation: enText,
        translations: [{ name: 'Bhikkhu Sujato (CC0)', text: enText, isPrimary: true }],
        language: 'pali',
        verseOrder: ++order,
      });
      written += 1;
    }
  }

  await prisma.text.update({
    where: { textId: 'dhammapada' },
    data: { verseCount: written, bookCount: 1 },
  });
  console.log(`  ✓ Dhammapada: ${written} verses ingested`);
  return written;
}

async function ingestTao(): Promise<number> {
  console.log('\n☯️  Tao Te Ching (James Legge 1891, Public Domain)');
  await ensureTextRow('tao');

  const res = await fetch(
    'https://raw.githubusercontent.com/standardebooks/laozi_tao-te-ching_james-legge/master/src/epub/text/tao-te-ching.xhtml'
  );
  if (!res.ok) {
    throw new Error(`Failed to fetch Tao Te Ching: HTTP ${res.status}`);
  }
  const html = await res.text();

  // Standard Ebooks marks each chapter as `<section id="chapter-1" ...>...</section>`
  const sections = [...html.matchAll(/<section[^>]+id="chapter-(\d+)"[^>]*>([\s\S]*?)<\/section>/g)];

  await upsertBook({
    textId: 'tao',
    bookId: 'tao-te-ching',
    name: 'Tao Te Ching',
    chapterCount: sections.length || 81,
    verseCount: sections.length || 81,
    order: 1,
    testament: 'eastern',
    category: 'daoist',
  });

  let order = 0;
  let written = 0;

  for (const match of sections) {
    const chapterNum = Number(match[1]);
    const body = match[2];
    const paragraphs = [...body.matchAll(/<p[^>]*>([\s\S]*?)<\/p>/g)]
      .map((p) => cleanText(p[1]))
      .filter(Boolean);
    const fullText = paragraphs.join(' ');
    if (!fullText) continue;

    await upsertPassage({
      passageKey: `tao:tao-te-ching:${chapterNum}:1`,
      textId: 'tao',
      bookSlug: 'tao-te-ching',
      chapter: chapterNum,
      verse: 1,
      originalText: '',
      translation: fullText,
      translations: [{ name: 'James Legge (1891)', text: fullText, isPrimary: true }],
      language: 'chinese',
      verseOrder: ++order,
    });
    written += 1;
  }

  await prisma.text.update({
    where: { textId: 'tao' },
    data: { verseCount: written, bookCount: 1 },
  });
  console.log(`  ✓ Tao Te Ching: ${written} chapters ingested`);
  return written;
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const onlyIdx = args.indexOf('--only');
  const only = onlyIdx >= 0 ? args[onlyIdx + 1]?.toLowerCase() : null;

  let total = 0;
  if (!only || only === 'gita') total += await ingestGita();
  if (!only || only === 'dhammapada') total += await ingestDhammapada();
  if (!only || only === 'tao') total += await ingestTao();

  invalidateCorpusCache();
  console.log(`\n✅ Wave 1 World Traditions complete: ${total} passages upserted.`);
}

main()
  .catch((err) => {
    console.error('[ingest-world-texts] failed:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
