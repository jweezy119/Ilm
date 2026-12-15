/**
 * Review status for the curated dating file.
 *
 * Default output is coverage plus every unreviewed claim, which is the list a
 * reviewer works through. `--packet` prints a Markdown table instead.
 *
 * Parsing through the shared schema is the gate: a claim marked `reviewed`
 * without a reviewer or a date fails validation, so this script exits non-zero
 * rather than reporting coverage it cannot back.
 */

import { readFileSync } from 'node:fs';
import { HistoricalContextSchema } from '@ilm/shared';

const DATA = new URL('../data/historical-context.json', import.meta.url);
const entries = HistoricalContextSchema.array().parse(JSON.parse(readFileSync(DATA, 'utf8')));

const rows = entries.flatMap((entry) =>
  entry.claims.map((claim) => ({ ...claim, textId: entry.textId, bookId: entry.bookId }))
);
type Row = (typeof rows)[number];

const reviewed = rows.filter((row) => row.review.status === 'reviewed');

function year(value: number): string {
  return value < 0 ? `${Math.abs(value)} BCE` : `${value} CE`;
}

function range(row: Row): string {
  return row.startYear === row.endYear ? year(row.startYear) : `${year(row.startYear)} – ${year(row.endYear)}`;
}

function where(row: Row): string {
  return row.bookId ? `${row.textId}:${row.bookId}` : `${row.textId} (corpus)`;
}

if (process.argv.includes('--packet')) {
  console.log('| Where | Claim | Range | Basis | Source | Review |');
  console.log('| --- | --- | --- | --- | --- | --- |');
  for (const row of rows) {
    console.log(
      `| ${where(row)} | ${row.label} | ${range(row)} | ${row.basis} | ${row.source} | ${row.review.status} |`
    );
  }
} else {
  console.log(`Dating review: ${reviewed.length}/${rows.length} claims reviewed across ${entries.length} entries.`);

  const unreviewed = rows.filter((row) => row.review.status === 'unreviewed');
  if (unreviewed.length > 0) {
    console.log('\nUnreviewed:');
    for (const row of unreviewed) {
      console.log(`  [ ] ${where(row)} · ${row.kind} · ${range(row)} · ${row.label}`);
    }
  }

  if (reviewed.length > 0) {
    console.log('\nReviewed:');
    for (const row of reviewed) {
      console.log(`  [x] ${where(row)} · ${range(row)} · ${row.review.reviewer} ${row.review.reviewedAt}`);
    }
  }
}
