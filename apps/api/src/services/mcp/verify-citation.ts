/**
 * Anti-Hallucination Citation & Quote Verifier (Zero Prose)
 *
 * Resolves either a canonical passageKey ("quran:2:1:255") or a human citation
 * ("Quran 2:255", "John 3:16", "Genesis 1:1", "Berakhot 1:1") and compares any
 * optional `claimedQuote` against the verbatim primary-source translation(s).
 *
 * Purely deterministic lexical verification — never generates commentary.
 */

import { parseCitation, type Passage } from '@ilm/shared';
import { getPassageByKey, resolvePassage } from '../passage';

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
    .replace(/[^a-z0-9\u0590-\u05ff\u0600-\u06ff\u0370-\u03ff\s]/g, ' ')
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

async function resolveAnyCitation(citation: string): Promise<Passage | null> {
  const trimmed = citation.trim();
  if (!trimmed) return null;

  // 1. Direct canonical key or built-in resolver
  const direct = (await getPassageByKey(trimmed)) ?? (await resolvePassage(trimmed));
  if (direct) return direct;

  // 2. Human citation parser ("Quran 2:255", "John 3:16", "Genesis 1:1")
  const matches = parseCitation(trimmed);
  for (const m of matches) {
    if (m.passageKey) {
      const found = await getPassageByKey(m.passageKey);
      if (found) return found;
    }
  }
  return null;
}

export async function verifyCitation(
  citation: string,
  claimedQuote?: string
): Promise<CitationVerificationResult> {
  const passage = await resolveAnyCitation(citation);
  if (!passage) {
    return {
      citation: citation.trim(),
      verdict: 'citation_not_found',
      resolvedPassageKey: null,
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

  const reference = `${passage.book} ${passage.chapter}:${passage.verse}`;
  const cleanClaim = claimedQuote?.trim() ?? '';

  if (!cleanClaim) {
    return {
      citation: citation.trim(),
      verdict: 'citation_verified_no_quote',
      resolvedPassageKey: passage.passageKey,
      reference,
      textId: passage.textId,
      originalText: passage.originalText,
      primaryTranslation: passage.translation,
      matchedTranslationName: passage.primaryTranslationName ?? 'primary',
      claimedQuote: null,
      substringMatch: false,
      tokenOverlap: null,
      zeroProse: true,
    };
  }

  const candidates: Array<{ name: string; text: string }> = [
    { name: passage.primaryTranslationName ?? 'primary', text: passage.translation },
    ...(passage.originalText ? [{ name: 'original', text: passage.originalText }] : []),
    ...(passage.alternativeTranslations ?? []).map((t) => ({ name: t.translator, text: t.text })),
  ];

  const comparison = compareClaimedQuote(cleanClaim, candidates);

  return {
    citation: citation.trim(),
    verdict: comparison.verdict,
    resolvedPassageKey: passage.passageKey,
    reference,
    textId: passage.textId,
    originalText: passage.originalText,
    primaryTranslation: passage.translation,
    matchedTranslationName: comparison.matchedTranslationName,
    claimedQuote: cleanClaim,
    substringMatch: comparison.substringMatch,
    tokenOverlap: comparison.tokenOverlap,
    zeroProse: true,
  };
}
