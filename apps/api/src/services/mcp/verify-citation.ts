/**
 * Anti-Hallucination Citation & Quote Verifier (Zero Prose)
 *
 * Resolves either a canonical passageKey ("quran:2:1:255") or a human citation
 * ("Quran 2:255", "John 3:16", "Genesis 1:1", "Berakhot 1:1") and compares any
 * optional `claimedQuote` against the verbatim primary-source translation(s).
 *
 * Purely deterministic lexical verification — never generates commentary.
 */

import { parseCitation, type Passage, type VerseRange } from '@ilm/shared';
import { getPassageByKey, getPassagesByKeys, resolvePassage } from '../passage';

const MAX_VERSE_RANGE_SPAN = 10;

export type CitationVerificationVerdict =
  | 'verified_exact'
  | 'verified_paraphrase'
  | 'mismatch'
  | 'citation_verified_no_quote'
  | 'citation_not_found';

export interface CitationVerificationResult {
  citation: string;
  verdict: CitationVerificationVerdict;
  resolvedPassageKey: string | null;
  resolvedPassageKeys: string[];
  verseRange: VerseRange | null;
  reference: string | null;
  textId: string | null;
  originalText: string | null;
  primaryTranslation: string | null;
  matchedTranslationName: string | null;
  claimedQuote: string | null;
  substringMatch: boolean;
  tokenOverlap: number | null;
  zeroProse: true;
}

const STOP_WORDS = new Set([
  'the', 'and', 'of', 'to', 'in', 'a', 'is', 'it', 'that', 'for', 'on', 'with',
  'as', 'be', 'by', 'at', 'from', 'or', 'an', 'are', 'was', 'were', 'this',
  'not', 'but', 'have', 'has', 'had', 'he', 'she', 'they', 'we', 'you', 'i',
]);

export function normalizeQuoteText(input: string): string {
  return input
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\u0590-\u05ff\u0600-\u06ff\u0370-\u03ff\u0900-\u097f\u4e00-\u9fff\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function significantWordSet(normalized: string): Set<string> {
  const tokens = normalized.split(' ').filter((w) => w.length >= 2 && !STOP_WORDS.has(w));
  return new Set(tokens.length > 0 ? tokens : normalized.split(' ').filter(Boolean));
}

export function compareClaimedQuote(
  claimedQuote: string,
  candidates: Array<{ name: string; text: string }>
): {
  verdict: 'verified_exact' | 'verified_paraphrase' | 'mismatch';
  substringMatch: boolean;
  tokenOverlap: number;
  matchedTranslationName: string | null;
} {
  const normClaim = normalizeQuoteText(claimedQuote);
  if (!normClaim) {
    return {
      verdict: 'mismatch',
      substringMatch: false,
      tokenOverlap: 0,
      matchedTranslationName: null,
    };
  }
  const claimWords = significantWordSet(normClaim);

  let bestOverlap = 0;
  let bestExact = false;
  let bestName: string | null = null;

  for (const cand of candidates) {
    const normCand = normalizeQuoteText(cand.text);
    if (!normCand) continue;

    const isSub = normCand.includes(normClaim);
    const candWords = significantWordSet(normCand);
    let hits = 0;
    for (const w of claimWords) {
      if (candWords.has(w)) hits += 1;
    }
    const overlap = claimWords.size > 0 ? hits / claimWords.size : 0;

    if (isSub && !bestExact) {
      bestExact = true;
      bestOverlap = Math.max(bestOverlap, Math.min(1, overlap));
      bestName = cand.name;
    } else if (!bestExact && overlap > bestOverlap) {
      bestOverlap = overlap;
      bestName = cand.name;
    }
  }

  const rounded = Math.round(bestOverlap * 1000) / 1000;
  if (bestExact || rounded >= 0.85) {
    return {
      verdict: 'verified_exact',
      substringMatch: bestExact,
      tokenOverlap: rounded,
      matchedTranslationName: bestName,
    };
  }
  if (rounded >= 0.45) {
    return {
      verdict: 'verified_paraphrase',
      substringMatch: false,
      tokenOverlap: rounded,
      matchedTranslationName: bestName,
    };
  }
  return {
    verdict: 'mismatch',
    substringMatch: false,
    tokenOverlap: rounded,
    matchedTranslationName: bestName,
  };
}

function parseDharmicEasternKey(trimmed: string): string | null {
  const gita = /^(?:bhagavad[\s-]+)?gita\s+(\d+)[:.\s]+(\d+)$/i.exec(trimmed);
  if (gita) return `gita:bhagavad-gita:${Number(gita[1])}:${Number(gita[2])}`;

  const dhp = /^(?:dhammapada|dhp\.?)\s+(\d+)[:.\s]+(\d+)$/i.exec(trimmed);
  if (dhp) return `dhammapada:dhammapada:${Number(dhp[1])}:${Number(dhp[2])}`;

  const tao = /^(?:tao(?:\s+te\s+ching)?|daodejing)\s+(?:ch(?:apter)?\.?\s*)?(\d+)(?:[:.](\d+))?$/i.exec(trimmed);
  if (tao) return `tao:tao-te-ching:${Number(tao[1])}:${tao[2] ? Number(tao[2]) : 1}`;

  const enoch = /^(?:1\s+|first\s+)?enoch\s+(\d+)[:.\s]+(\d+)$/i.exec(trimmed);
  if (enoch) return `enoch:1-enoch:${Number(enoch[1])}:${Number(enoch[2])}`;

  return null;
}

async function resolveAnyCitation(citation: string): Promise<Passage | null> {
  const trimmed = citation.trim();
  if (!trimmed) return null;

  // 1. Direct canonical key or built-in resolver
  const direct = (await getPassageByKey(trimmed)) ?? (await resolvePassage(trimmed));
  if (direct) return direct;

  // 2. Dharmic, Eastern & Enoch human citations ("Bhagavad Gita 2:47", "Tao Te Ching 1", "1 Enoch 1:1")
  const dharmicKey = parseDharmicEasternKey(trimmed);
  if (dharmicKey) {
    const found = await getPassageByKey(dharmicKey);
    if (found) return found;
  }

  // 3. Human citation parser ("Quran 2:255", "John 3:16", "Genesis 1:1", "Berakhot 1:1")
  const matches = parseCitation(trimmed);
  for (const m of matches) {
    if (m.passageKey) {
      const found = await getPassageByKey(m.passageKey);
      if (found) return found;
    }
  }
  return null;
}

async function resolveCitationPassages(citation: string): Promise<{
  passages: Passage[];
  verseRange: VerseRange | null;
}> {
  const trimmed = citation.trim();
  if (!trimmed) return { passages: [], verseRange: null };

  // Detect verse range like "John 3:16-17", "Quran 2:255–257", or "torah:Genesis:1:1-3"
  const rangeMatch = /^(.*[:.])(\d{1,3})\s*[-–—]\s*(\d{1,3})$/.exec(trimmed);
  if (rangeMatch) {
    const startVerse = Number(rangeMatch[2]);
    const endVerse = Number(rangeMatch[3]);
    if (startVerse > 0 && endVerse > startVerse) {
      const startCitation = `${rangeMatch[1]}${startVerse}`;
      const first = await resolveAnyCitation(startCitation);
      if (first) {
        const cappedEnd = Math.min(endVerse, startVerse + MAX_VERSE_RANGE_SPAN - 1);
        const keyParts = first.passageKey.split(':');
        if (keyParts.length >= 4) {
          const keyPrefix = keyParts.slice(0, -1).join(':');
          const keys: string[] = [];
          for (let v = startVerse; v <= cappedEnd; v += 1) {
            keys.push(`${keyPrefix}:${v}`);
          }
          const fetched = await getPassagesByKeys(keys);
          const sorted = [...fetched].sort((a, b) => a.verse - b.verse);
          if (sorted.length > 0) {
            const firstFound = sorted[0];
            const lastFound = sorted[sorted.length - 1];
            return {
              passages: sorted,
              verseRange:
                sorted.length > 1
                  ? { startVerse: firstFound.verse, endVerse: lastFound.verse }
                  : null,
            };
          }
        }
        return { passages: [first], verseRange: null };
      }
    }
  }

  const single = await resolveAnyCitation(trimmed);
  return { passages: single ? [single] : [], verseRange: null };
}

export async function verifyCitation(
  citation: string,
  claimedQuote?: string
): Promise<CitationVerificationResult> {
  const { passages, verseRange } = await resolveCitationPassages(citation);
  if (passages.length === 0) {
    return {
      citation: citation.trim(),
      verdict: 'citation_not_found',
      resolvedPassageKey: null,
      resolvedPassageKeys: [],
      verseRange: null,
      reference: null,
      textId: null,
      originalText: null,
      primaryTranslation: null,
      matchedTranslationName: null,
      claimedQuote: claimedQuote?.trim() || null,
      substringMatch: false,
      tokenOverlap: null,
      zeroProse: true,
    };
  }

  const first = passages[0];
  const last = passages[passages.length - 1];
  const isRange = passages.length > 1;
  const reference = isRange
    ? `${first.book} ${first.chapter}:${first.verse}-${last.verse}`
    : `${first.book} ${first.chapter}:${first.verse}`;
  const resolvedPassageKeys = passages.map((p) => p.passageKey);

  const originalText = passages
    .map((p) => p.originalText)
    .filter((t): t is string => Boolean(t && t.trim()))
    .join(' ') || null;
  const primaryTranslation = passages.map((p) => p.translation).join(' ');
  const cleanClaim = claimedQuote?.trim() ?? '';

  if (!cleanClaim) {
    return {
      citation: citation.trim(),
      verdict: 'citation_verified_no_quote',
      resolvedPassageKey: first.passageKey,
      resolvedPassageKeys,
      verseRange,
      reference,
      textId: first.textId,
      originalText,
      primaryTranslation,
      matchedTranslationName: first.primaryTranslationName ?? 'primary',
      claimedQuote: null,
      substringMatch: false,
      tokenOverlap: null,
      zeroProse: true,
    };
  }

  // Merge alternative translations per translator across the verse range
  const altByTranslator = new Map<string, string[]>();
  for (const p of passages) {
    for (const alt of p.alternativeTranslations ?? []) {
      const list = altByTranslator.get(alt.translator) ?? [];
      list.push(alt.text);
      altByTranslator.set(alt.translator, list);
    }
  }

  const candidates: Array<{ name: string; text: string }> = [
    { name: first.primaryTranslationName ?? 'primary', text: primaryTranslation },
    ...(originalText ? [{ name: 'original', text: originalText }] : []),
    ...[...altByTranslator.entries()].map(([translator, parts]) => ({
      name: translator,
      text: parts.join(' '),
    })),
  ];

  const comparison = compareClaimedQuote(cleanClaim, candidates);

  return {
    citation: citation.trim(),
    verdict: comparison.verdict,
    resolvedPassageKey: first.passageKey,
    resolvedPassageKeys,
    verseRange,
    reference,
    textId: first.textId,
    originalText,
    primaryTranslation,
    matchedTranslationName: comparison.matchedTranslationName,
    claimedQuote: cleanClaim,
    substringMatch: comparison.substringMatch,
    tokenOverlap: comparison.tokenOverlap,
    zeroProse: true,
  };
}
