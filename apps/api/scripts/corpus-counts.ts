/**
 * Read the corpus counts that the manifest must describe.
 *
 * One query family, one definition: passages/books/texts are row counts, and
 * `partial` is true when the DB disagrees with the eleven-text catalogue or any
 * passage lacks an English primary translation. The generator and the checker
 * both call this, so a manifest cannot be regenerated from a different question
 * than the one it asserts.
 */
import { prisma } from '../src/lib/db';
import { TextId, TEXT_METADATA } from '@ilm/shared';
import { TEXT_TRADITION_ID } from '@ilm/shared/constants';

export interface CorpusCounts {
  passagesCount: number;
  booksCount: number;
  textsCount: number;
  traditionsCount: number;
  traditionIds: string[];
  partial: boolean;
  textIds: string[];
  problems: string[];
}

export async function readCorpusCounts(): Promise<CorpusCounts> {
  const totalsRows = await prisma.$queryRaw<Array<{ passages: number; texts: number }>>`
    SELECT count(*)::int AS passages, count(DISTINCT text_id)::int AS texts
    FROM passages
  `;
  const totals = totalsRows[0];
  if (!totals) throw new Error('passage count query returned no rows');
  const booksCount = await prisma.book.count();
  const textsCount = await prisma.text.count();

  const textRows = await prisma.$queryRaw<
    Array<{ text_id: string; passages: number; books: number }>
  >`
    SELECT p.text_id,
           count(DISTINCT p.id)::int AS passages,
           count(DISTINCT b.id)::int AS books
    FROM passages p
    JOIN books b ON b.id = p.book_ref
    GROUP BY p.text_id
  `;

  const untranslatedRows = await prisma.$queryRaw<Array<{ count: number }>>`
    SELECT count(*)::int AS count
    FROM passages p
    WHERE p.primary_translation = ''
       OR NOT EXISTS (
         SELECT 1
         FROM passage_translations pt
         JOIN translations t ON t.id = pt.translation_id
         WHERE pt.passage_id = p.id
           AND t.language = 'english'
           AND btrim(pt.text) <> ''
       )
  `;
  const untranslated = untranslatedRows[0];
  if (!untranslated) throw new Error('translation audit query returned no rows');

  const expectedTextIds = Object.keys(TEXT_METADATA).sort();
  const actualTextIds = textRows.map((row) => row.text_id).sort();
  const traditionIds = [
    ...new Set(
      actualTextIds
        .map((textId) => TEXT_TRADITION_ID[textId as TextId])
        .filter((traditionId): traditionId is string => Boolean(traditionId)),
    ),
  ].sort();
  const unmappedTexts = actualTextIds.filter(
    (textId) => !TEXT_TRADITION_ID[textId as TextId],
  );
  const problems: string[] = [];

  if (unmappedTexts.length > 0) {
    problems.push(`passages reference texts without a tradition mapping: ${unmappedTexts.join(', ')}`);
  }

  if (totals.passages !== textRows.reduce((sum, row) => sum + row.passages, 0)) {
    problems.push('passage count does not match the per-text breakdown');
  }
  if (totals.texts !== expectedTextIds.length) {
    problems.push(`texts table has ${totals.texts} rows, expected ${expectedTextIds.length}`);
  }
  if (actualTextIds.length !== expectedTextIds.length) {
    problems.push('passages reference a text outside the eleven-text catalogue');
  }
  if (booksCount !== textRows.reduce((sum, row) => sum + row.books, 0)) {
    problems.push('book count does not match the per-text breakdown');
  }
  if (Number(untranslated.count) !== 0) {
    problems.push(`${Number(untranslated.count)} passages lack a non-empty English translation`);
  }

  return {
    passagesCount: totals.passages,
    booksCount,
    textsCount,
    traditionsCount: traditionIds.length,
    traditionIds,
    partial: problems.length > 0,
    textIds: actualTextIds,
    problems,
  };
}