/**
 * Dating and origin for a passage's book, from a curated and sourced file.
 *
 * This is reference data, not generated text. Every claim in the file carries
 * its basis and a citation, and an entry that fails validation is not served:
 * the product's claim is that nothing on screen is asserted without a label.
 *
 * The file is read once per process. It ships with the API deployment, so a
 * missing file is a deployment error, but it degrades to "no context" rather
 * than failing every passage read.
 */

import { readFileSync } from 'node:fs';
import { HistoricalContextSchema, type HistoricalContext, type TextId } from '@ilm/shared';

const DATA_FILE = new URL('../../data/historical-context.json', import.meta.url);

/** Case, spaces and punctuation vary between slugs; the identity does not. */
function normalizeBookId(bookId: string): string {
  return bookId.toLowerCase().replace(/[^a-z0-9]/g, '');
}

let entries: Map<string, HistoricalContext> | null = null;

function load(): Map<string, HistoricalContext> {
  if (entries) return entries;

  try {
    const raw: unknown = JSON.parse(readFileSync(DATA_FILE, 'utf8'));
    const parsed = HistoricalContextSchema.array().parse(raw);
    entries = new Map();
    for (const entry of parsed) {
      const key = entry.bookId ? `${entry.textId}:${normalizeBookId(entry.bookId)}` : `${entry.textId}:*`;
      entries.set(key, entry);
    }
  } catch (error) {
    // Never fail a passage read because reference data is absent or malformed.
    // Said loudly once, because a silent empty card would look like "no data".
    console.error('[historical-context] could not load curated dating:', (error as Error).message);
    entries = new Map();
  }

  return entries;
}

/**
 * Dating for a book, merged with its corpus-level entry.
 *
 * Book claims come first (they are the more specific answer), then corpus
 * claims such as the manuscript witnesses. A book origin wins over the corpus
 * origin. Returns undefined when nothing is recorded, so the UI can say so
 * rather than render an empty section.
 */
export function getHistoricalContext(textId: TextId, bookId?: string): HistoricalContext | undefined {
  const map = load();
  const corpus = map.get(`${textId}:*`);
  const book = bookId ? map.get(`${textId}:${normalizeBookId(bookId)}`) : undefined;
  if (!corpus && !book) return undefined;

  const claims = [...(book?.claims ?? []), ...(corpus?.claims ?? [])];
  const origin = book?.origin ?? corpus?.origin;
  if (claims.length === 0 && !origin) return undefined;

  // bookId is deliberately not echoed: the caller already has the passage, and
  // echoing the request's spelling would make two equivalent lookups differ.
  return {
    textId,
    claims,
    ...(origin ? { origin } : {}),
  };
}
