/**
 * A figure named across traditions.
 *
 * The relation between Isa in the Quran and Jesus in the Gospels is not one this
 * product gets to assert. The Quran asserts it: at 3:45 and 4:171 it names Isa as
 * "the Messiah, Jesus the son of Mary". So the basis is two passages in the corpus
 * and the page links them, and what this returns is a name — where the figure is
 * called something, in which form, and how much of each corpus carries the name.
 *
 * What it deliberately does not do is infer identity from a name match. A mention is
 * a mention because a passage contains one of the forms and nothing else. The
 * difference is not pedantry: searching the Hebrew for the Talmudic form returns 121
 * Old Testament passages, and every one of them is Joshua son of Jozadak, the high
 * priest who returned from Babylon, spelled identically. A relation built on the
 * name alone would have linked Jesus of Nazareth to a Levitical priest of the Persian
 * period and looked entirely reasonable while doing it.
 *
 * The counts are reported with their unit, because the corpora are not measured the
 * same way and printing the numbers side by side without it invents a comparison.
 * The Quran corpus holds one passage per surah and the New Testament one per verse,
 * so "26" and "963" count different things and the page must not imply otherwise.
 */

import { prisma } from '../lib/db';
import { TEXT_METADATA, type FigureSummary, type TextId } from '@ilm/shared';

/** How many passages to show per corpus. */
const SAMPLE = 4;

export interface FigureCorpus {
  textId: TextId;
  name: string;
  direction: 'rtl' | 'ltr';
  /**
   * How this corpus is divided, because the counts are not comparable without it.
   * 'surah' for the Quran, 'verse' for the rest.
   */
  unit: string;
  mentions: number;
  /** The surface forms this corpus uses, which is most of what is interesting. */
  forms: string[];
  stance: string;
  sample: Array<{ passageKey: string; book: string; chapter: number; verse: number; text: string }>;
}

export interface FigureDetail {
  slug: string;
  name: string;
  basis: {
    identification?: string;
    passageKeys?: string[];
    excluded?: { corpora: string[]; reasons?: Record<string, string> };
  };
  corpora: FigureCorpus[];
  /** Corpora deliberately not shown, with the reason for each. */
  absent: Array<{ textId: string; name: string; reason: string }>;
  totalMentions: number;
}

/** The unit a corpus is counted in. The Quran is ingested one passage per surah. */
function unitFor(textId: TextId): string {
  return textId === 'quran' ? 'surah' : 'verse';
}

export async function getFigure(slug: string, limit = SAMPLE): Promise<FigureDetail | null> {
  const figure = await prisma.figure.findUnique({ where: { slug } });
  if (!figure) return null;

  /*
   * Counts in SQL, not by loading every mention.
   *
   * A figure like Jesus has around a thousand mentions, and the page shows four
   * per corpus. Selecting them all, each with its full translation, just to read
   * `list.length` was most of the payload for none of the answer.
   */
  const counts = await prisma.$queryRaw<Array<{ text_id: string; mentions: number; forms: string[] | null }>>`
    SELECT p.text_id, count(*)::int AS mentions, array_agg(DISTINCT m.form) AS forms
    FROM figure_mentions m
    JOIN passages p ON p.id = m.passage_id
    WHERE m.figure_id = ${figure.id}
    GROUP BY p.text_id
  `;
  const countByText = new Map(counts.map((row) => [row.text_id as TextId, row]));

  /*
   * One query for the samples, windowed per corpus: the first `limit` mentions of
   * each corpus in reading order. A global LIMIT would let the largest corpus fill
   * every column.
   */
  const samples = await prisma.$queryRaw<
    Array<{
      text_id: string;
      passage_key: string;
      book_slug: string;
      chapter_num: number;
      verse_num: number;
      primary_translation: string;
      stance: string;
    }>
  >`
    SELECT text_id, passage_key, book_slug, chapter_num, verse_num, primary_translation, stance
    FROM (
      SELECT p.text_id, p.passage_key, p.book_slug, p.chapter_num, p.verse_num,
             p.primary_translation, m.stance,
             row_number() OVER (PARTITION BY p.text_id ORDER BY p.verse_order) AS rn
      FROM figure_mentions m
      JOIN passages p ON p.id = m.passage_id
      WHERE m.figure_id = ${figure.id}
    ) ranked
    WHERE rn <= ${limit}
  `;
  const samplesByText = new Map<TextId, typeof samples>();
  for (const row of samples) {
    const textId = row.text_id as TextId;
    const list = samplesByText.get(textId) ?? [];
    list.push(row);
    samplesByText.set(textId, list);
  }

  // Corpus order is the reading order of the product: scripture, then traditions
  // commenting on it, so the columns do not reshuffle between figures.
  const order: TextId[] = ['torah', 'ot', 'talmud', 'nt', 'enoch', 'quran', 'bukhari', 'muslim'];
  const corpora: FigureCorpus[] = [];

  for (const textId of order) {
    const count = countByText.get(textId);
    if (!count || count.mentions === 0) continue;
    const meta = TEXT_METADATA[textId];
    const list = samplesByText.get(textId) ?? [];

    corpora.push({
      textId,
      name: meta.name,
      direction: meta.direction,
      unit: unitFor(textId),
      mentions: count.mentions,
      forms: (count.forms ?? []).filter(Boolean),
      stance: list[0]?.stance ?? 'attesting',
      sample: list.map((m) => ({
        passageKey: m.passage_key,
        book: m.book_slug,
        chapter: m.chapter_num,
        verse: m.verse_num,
        text: m.primary_translation,
      })),
    });
  }

  // Everything we hold that has no mention, with the recorded reason. Never a bare
  // gap: an absent column on this page would read as a silence in the tradition.
  const excluded = figure.basis as { excluded?: { corpora?: string[]; reasons?: Record<string, string> } };
  const reasons = excluded.excluded?.reasons ?? {};
  const present = new Set(corpora.map((c) => c.textId));
  const absent = (excluded.excluded?.corpora ?? [])
    .filter((id) => !present.has(id as TextId))
    .map((id) => ({
      textId: id,
      name: TEXT_METADATA[id as TextId]?.name ?? id,
      reason: reasons[id] ?? 'No mention recorded in this corpus.',
    }));

  return {
    slug: figure.slug,
    name: figure.name,
    basis: figure.basis as FigureDetail['basis'],
    corpora,
    absent,
    totalMentions: counts.reduce((sum, row) => sum + row.mentions, 0),
  };
}

/**
 * The figures a passage names.
 *
 * So the passage page can offer the relation from where a reader meets the figure,
 * rather than only from a figure index they have to know exists.
 */
export async function getFiguresForPassage(passageId: string): Promise<
  Array<{ slug: string; name: string; form: string; stance: string }>
> {
  const rows = await prisma.figureMention.findMany({
    where: { passageId },
    select: { form: true, stance: true, figure: { select: { slug: true, name: true } } },
  });
  return rows.map((r) => ({
    slug: r.figure.slug,
    name: r.figure.name,
    form: r.form,
    stance: r.stance,
  }));
}

/**
 * All recorded figures, with per-corpus mention counts and distinct surface forms.
 * Powers the `/figures` directory without running N separate queries.
 */
export async function listFigures(): Promise<FigureSummary[]> {
  const figures = await prisma.figure.findMany({
    orderBy: { name: 'asc' },
    select: {
      id: true,
      slug: true,
      name: true,
      mentions: {
        select: {
          form: true,
          passage: { select: { textId: true } },
        },
      },
    },
  });

  const order: TextId[] = ['torah', 'ot', 'talmud', 'nt', 'enoch', 'quran', 'bukhari', 'muslim'];

  return figures.map((f) => {
    const counts = new Map<TextId, number>();
    const forms = new Set<string>();
    for (const m of f.mentions) {
      const tid = m.passage.textId as TextId;
      counts.set(tid, (counts.get(tid) ?? 0) + 1);
      if (m.form) forms.add(m.form);
    }

    const corpora = order
      .filter((tid) => (counts.get(tid) ?? 0) > 0)
      .map((tid) => ({
        textId: tid,
        name: TEXT_METADATA[tid].name,
        unit: unitFor(tid),
        mentions: counts.get(tid) ?? 0,
      }));

    return {
      slug: f.slug,
      name: f.name,
      totalMentions: f.mentions.length,
      forms: [...forms],
      corpora,
    };
  });
}
