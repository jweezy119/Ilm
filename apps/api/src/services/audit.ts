/**
 * One-Shot Scripture & Citation Auditor (Zero Prose)
 *
 * Extracts every scripture citation and adjacent claimed quote from a pasted
 * lecture, khutbah, sermon, article, transcript, or LLM answer, then verifies
 * each reference in parallel against Ilm's 9 primary-source corpora.
 *
 * Strictly deterministic lexical verification — never generates commentary.
 */

import { parseCitation, type TextAuditItem, type TextAuditResult } from '@ilm/shared';
import { verifyCitation } from './mcp/verify-citation';
import { passageWebUrl } from './mcp/tools';

export const MAX_AUDIT_TEXT_CHARS = 30_000;
export const MAX_AUDIT_CITATIONS = 30;

export interface ExtractedCitation {
  rawCitation: string;
  normalizedCitation: string;
  claimedQuote: string | null;
  contextSnippet: string;
  startIndex: number;
  endIndex: number;
}

interface RawSpan {
  rawCitation: string;
  normalizedCitation: string;
  startIndex: number;
  endIndex: number;
}

interface QuoteSpan {
  quote: string;
  startIndex: number;
  endIndex: number;
}

const CANONICAL_KEY_RE =
  /\b(?:quran|talmud|torah|ot|nt|bukhari|muslim|enoch|gita|dhammapada|tao):[a-zA-Z0-9 _-]+:\d+:\d+(?:[-–—]\d{1,3})?\b/g;

const QURAN_RE =
  /\b(?:(?:al-?)?qur['’`]?an|surah?(?:\s+[a-zA-Z][a-zA-Z'’-]{1,24})?|q\.?)\s+(\d{1,3})\s*:\s*(\d{1,3})(?:\s*[-–—]\s*(\d{1,3}))?\b/gi;

const DHARMIC_EASTERN_RE =
  /\b(?:(?:bhagavad[\s-]+)?gita\s+\d{1,2}\s*:\s*\d{1,3}(?:\s*[-–—]\s*\d{1,3})?|(?:dhammapada|dhp\.?)\s+\d{1,2}\s*:\s*\d{1,3}(?:\s*[-–—]\s*\d{1,3})?|(?:tao(?:\s+te\s+ching)?|daodejing)\s+(?:ch(?:apter)?\.?\s*)?\d{1,2}(?:\s*:\s*\d{1,3}(?:\s*[-–—]\s*\d{1,3})?)?|(?:1\s+|first\s+)?enoch\s+\d{1,3}\s*:\s*\d{1,3}(?:\s*[-–—]\s*\d{1,3})?)\b/gi;

// Candidate book + chapter:verse(-endVerse) pattern; every match is validated through parseCitation()
// so timestamps ("3:15 pm") or prose ("Ratio 2:1") are never misclassified as citations.
const GENERAL_BOOK_RE =
  /\b(?:[123]\s+)?[A-Z][a-zA-Z]{2,20}(?:\s+(?:of\s+)?[A-Z][a-zA-Z]{2,20}){0,2}\s+\d{1,3}\s*:\s*\d{1,3}(?:\s*[-–—]\s*\d{1,3})?\b/g;

// Arabic Quran references:
//   - "سورة البقرة 2:255", "القرآن ٢:٢٥٥-٢٥٧", "قرآن 24:35"
//   - "البقرة 2:255", "سورة الفاتحة 1:1-7"
const NUM_CHAR = '[0-9\\u0660-\\u0669\\u06f0-\\u06f9]';
const ARABIC_PREFIX_QURAN_RE = new RegExp(
  `(?:سورة|سوره|القرآن|القران|قرآن|قران)(?:\\s+[\\u0600-\\u06ff]{2,20}){0,2}\\s+(${NUM_CHAR}{1,3})\\s*:\\s*(${NUM_CHAR}{1,3})(?:\\s*[-–—]\\s*(${NUM_CHAR}{1,3}))?`,
  'g'
);
const ARABIC_SURAH_NUM_RE = new RegExp(
  `([\\u0621-\\u064a\\u0671\\u064b-\\u065f]{2,20}(?:\\s+[\\u0621-\\u064a\\u0671\\u064b-\\u065f]{2,15})?)\\s+(${NUM_CHAR}{1,3})\\s*:\\s*(${NUM_CHAR}{1,3})(?:\\s*[-–—]\\s*(${NUM_CHAR}{1,3}))?`,
  'g'
);

// Hebrew Torah / Tanakh references: "בראשית 1:1", "בבראשית 1:1-3", "תהילים 23:1", "שמואל א 17:45"
const HEBREW_BOOK_RE = new RegExp(
  `([\\u0590-\\u05ff]{2,15}(?:\\s+[\\u0590-\\u05ff]{1,15}){0,2})\\s+(${NUM_CHAR}{1,3})\\s*:\\s*(${NUM_CHAR}{1,3})(?:\\s*[-–—]\\s*(${NUM_CHAR}{1,3}))?`,
  'g'
);

const QUOTE_RE = /(?:"([^"\n]{12,600})"|“([^”\n]{12,600})”|«([^»\n]{12,600})»|״([^״\n]{12,600})״)/g;

function normalizeDigits(input: string): string {
  return input
    .replace(/[\u0660-\u0669]/g, (c) => String(c.charCodeAt(0) - 0x0660))
    .replace(/[\u06f0-\u06f9]/g, (c) => String(c.charCodeAt(0) - 0x06f0));
}

function foldArabic(input: string): string {
  return input
    .replace(/[\u064b-\u065f\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/\s+/g, ' ')
    .trim();
}

function foldHebrew(input: string): string {
  return input
    .replace(/[\u0591-\u05c7]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

// Common Arabic surah names (diacritics/hamza folded, without leading ال) -> surah number
const ARABIC_SURAH_NAMES: Record<string, number> = {
  فاتحه: 1, بقره: 2, 'ال عمران': 3, نساء: 4, مائده: 5, انعام: 6, اعراف: 7, انفال: 8,
  توبه: 9, يونس: 10, هود: 11, يوسف: 12, رعد: 13, ابراهيم: 14, حجر: 15, نحل: 16,
  اسراء: 17, كهف: 18, مريم: 19, طه: 20, انبياء: 21, حج: 22, مؤمنون: 23, نور: 24,
  فرقان: 25, شعراء: 26, نمل: 27, قصص: 28, عنكبوت: 29, روم: 30, لقمان: 31, سجده: 32,
  احزاب: 33, سبا: 34, فاطر: 35, يس: 36, صافات: 37, ص: 38, زمر: 39, غافر: 40,
  فصلت: 41, شوري: 42, زخرف: 43, دخان: 44, جاثيه: 45, احقاف: 46, محمد: 47, فتح: 48,
  حجرات: 49, ق: 50, ذاريات: 51, طور: 52, نجم: 53, قمر: 54, رحمن: 55, واقعه: 56,
  حديد: 57, مجادله: 58, حشر: 59, ممتحنه: 60, صف: 61, جمعه: 62, منافقون: 63, تغابن: 64,
  طلاق: 65, تحريم: 66, ملك: 67, قلم: 68, حاقه: 69, معارج: 70, نوح: 71, جن: 72,
  مزمل: 73, مدثر: 74, قيامه: 75, انسان: 76, مرسلات: 77, نبا: 78, نازعات: 79, عبس: 80,
  تكوير: 81, انفطار: 82, مطففين: 83, انشقاق: 84, بروج: 85, طارق: 86, اعلي: 87, غاشيه: 88,
  فجر: 89, بلد: 90, شمس: 91, ليل: 92, ضحي: 93, شرح: 94, تين: 95, علق: 96,
  قدر: 97, بينه: 98, زلزله: 99, عاديات: 100, قارعه: 101, تكاثر: 102, عصر: 103, همزه: 104,
  فيل: 105, قريش: 106, ماعون: 107, كوثر: 108, كافرون: 109, نصر: 110, مسد: 111, اخلاص: 112,
  فلق: 113, ناس: 114,
};

const HEBREW_BOOK_NAMES: Record<string, string> = {
  בראשית: 'Genesis',
  שמות: 'Exodus',
  ויקרא: 'Leviticus',
  במדבר: 'Numbers',
  דברים: 'Deuteronomy',
  יהושע: 'Joshua',
  שופטים: 'Judges',
  'שמואל א': '1 Samuel',
  'שמואל ב': '2 Samuel',
  'מלכים א': '1 Kings',
  'מלכים ב': '2 Kings',
  ישעיהו: 'Isaiah',
  ישעיה: 'Isaiah',
  ירמיהו: 'Jeremiah',
  ירמיה: 'Jeremiah',
  יחזקאל: 'Ezekiel',
  הושע: 'Hosea',
  יואל: 'Joel',
  עמוס: 'Amos',
  עובדיה: 'Obadiah',
  יונה: 'Jonah',
  מיכה: 'Micah',
  נחום: 'Nahum',
  חבקוק: 'Habakkuk',
  צפניה: 'Zephaniah',
  חגי: 'Haggai',
  זכריה: 'Zechariah',
  מלאכי: 'Malachi',
  תהילים: 'Psalms',
  תהלים: 'Psalms',
  משלי: 'Proverbs',
  איוב: 'Job',
  'שיר השירים': 'Song of Solomon',
  רות: 'Ruth',
  איכה: 'Lamentations',
  קהלת: 'Ecclesiastes',
  אסתר: 'Esther',
  דניאל: 'Daniel',
  עזרא: 'Ezra',
  נחמיה: 'Nehemiah',
  'דברי הימים א': '1 Chronicles',
  'דברי הימים ב': '2 Chronicles',
};

function resolveArabicSurah(rawName: string): number | null {
  const folded = foldArabic(rawName);
  const withoutAl = folded.startsWith('ال') ? folded.slice(2) : folded;
  return ARABIC_SURAH_NAMES[folded] ?? ARABIC_SURAH_NAMES[withoutAl] ?? null;
}

function resolveHebrewBook(rawName: string): string | null {
  const folded = foldHebrew(rawName);
  if (HEBREW_BOOK_NAMES[folded]) return HEBREW_BOOK_NAMES[folded];
  // Handle Hebrew proclitic prefixes like ב ("בבראשית"), ו ("ושמות"), וב ("ובשמות"), מ ("מתהילים")
  const stripped = folded.replace(/^(?:וב|וכ|ול|ומ|ו|ב|כ|ל|מ)/, '');
  if (stripped !== folded && HEBREW_BOOK_NAMES[stripped]) {
    return HEBREW_BOOK_NAMES[stripped];
  }
  return null;
}

function extractQuotes(text: string): QuoteSpan[] {
  const quotes: QuoteSpan[] = [];
  for (const m of text.matchAll(QUOTE_RE)) {
    const quote = (m[1] ?? m[2] ?? m[3] ?? m[4] ?? '').trim();
    if (!quote || m.index === undefined) continue;
    quotes.push({
      quote,
      startIndex: m.index,
      endIndex: m.index + m[0].length,
    });
  }
  return quotes;
}

function overlapsExisting(spans: RawSpan[], start: number, end: number): boolean {
  return spans.some((s) => start < s.endIndex && end > s.startIndex);
}

function nearestQuote(
  text: string,
  span: RawSpan,
  quotes: QuoteSpan[]
): string | null {
  let best: { quote: string; distance: number } | null = null;
  for (const q of quotes) {
    // Ignore quotes that contain the citation itself.
    if (q.startIndex <= span.startIndex && q.endIndex >= span.endIndex) continue;

    const distance =
      q.endIndex <= span.startIndex
        ? span.startIndex - q.endIndex
        : q.startIndex >= span.endIndex
          ? q.startIndex - span.endIndex
          : 0;

    if (distance > 120) continue;

    // Require same paragraph (no double-newline boundary between quote and citation).
    const betweenStart = Math.min(q.endIndex, span.endIndex);
    const betweenEnd = Math.max(q.startIndex, span.startIndex);
    const between = text.slice(betweenStart, betweenEnd);
    if (/\n\s*\n/.test(between)) continue;

    if (!best || distance < best.distance) {
      best = { quote: q.quote, distance };
    }
  }
  return best?.quote ?? null;
}

function buildContextSnippet(text: string, start: number, end: number): string {
  const from = Math.max(0, start - 70);
  const to = Math.min(text.length, end + 90);
  const slice = text.slice(from, to).replace(/\s+/g, ' ').trim();
  return `${from > 0 ? '…' : ''}${slice}${to < text.length ? '…' : ''}`;
}

export function extractCitationsFromText(rawText: string): {
  extracted: ExtractedCitation[];
  truncated: boolean;
} {
  const text = rawText.slice(0, MAX_AUDIT_TEXT_CHARS);
  const spans: RawSpan[] = [];

  // 1. Canonical passage keys (highest precision)
  for (const m of text.matchAll(CANONICAL_KEY_RE)) {
    if (m.index === undefined) continue;
    const raw = m[0].trim();
    spans.push({
      rawCitation: raw,
      normalizedCitation: raw,
      startIndex: m.index,
      endIndex: m.index + m[0].length,
    });
  }

  // 2. Quran / Surah citations (English & transliterated)
  for (const m of text.matchAll(QURAN_RE)) {
    if (m.index === undefined) continue;
    const start = m.index;
    const end = start + m[0].length;
    if (overlapsExisting(spans, start, end)) continue;
    const rangeSuffix = m[3] ? `-${Number(m[3])}` : '';
    spans.push({
      rawCitation: m[0].trim(),
      normalizedCitation: `Quran ${Number(m[1])}:${Number(m[2])}${rangeSuffix}`,
      startIndex: start,
      endIndex: end,
    });
  }

  // 2b. Arabic Quran citations (explicit سورة / القرآن prefix or named surah, Western or Arabic-Indic digits)
  for (const m of text.matchAll(ARABIC_PREFIX_QURAN_RE)) {
    if (m.index === undefined) continue;
    const start = m.index;
    const end = start + m[0].length;
    if (overlapsExisting(spans, start, end)) continue;
    const surah = Number(normalizeDigits(m[1]));
    const ayah = Number(normalizeDigits(m[2]));
    const endAyah = m[3] ? Number(normalizeDigits(m[3])) : null;
    if (surah < 1 || surah > 114 || ayah < 1) continue;
    const rangeSuffix = endAyah && endAyah > ayah ? `-${endAyah}` : '';
    spans.push({
      rawCitation: m[0].trim(),
      normalizedCitation: `Quran ${surah}:${ayah}${rangeSuffix}`,
      startIndex: start,
      endIndex: end,
    });
  }

  for (const m of text.matchAll(ARABIC_SURAH_NUM_RE)) {
    if (m.index === undefined) continue;
    const rawName = m[1].trim();
    const parts = rawName.split(/\s+/);
    let surahFromName: number | null = null;
    let matchedRawPrefix = rawName;
    for (let i = 0; i < parts.length; i += 1) {
      const candidate = parts.slice(i).join(' ');
      const found = resolveArabicSurah(candidate);
      if (found) {
        surahFromName = found;
        matchedRawPrefix = candidate;
        break;
      }
    }
    if (!surahFromName) continue;

    const fullMatch = m[0];
    const nameOffset = fullMatch.indexOf(matchedRawPrefix);
    const adjStart = m.index + (nameOffset > 0 ? nameOffset : 0);
    const end = m.index + fullMatch.length;
    if (overlapsExisting(spans, adjStart, end)) continue;

    const surah = Number(normalizeDigits(m[2]));
    const ayah = Number(normalizeDigits(m[3]));
    const endAyah = m[4] ? Number(normalizeDigits(m[4])) : null;
    if (surah !== surahFromName || ayah < 1) continue;
    const rangeSuffix = endAyah && endAyah > ayah ? `-${endAyah}` : '';
    const trimmedRaw = fullMatch.slice(nameOffset > 0 ? nameOffset : 0).trim();
    spans.push({
      rawCitation: trimmedRaw,
      normalizedCitation: `Quran ${surah}:${ayah}${rangeSuffix}`,
      startIndex: adjStart,
      endIndex: end,
    });
  }

  // 2c. Hebrew Torah / Tanakh citations ("בראשית 1:1", "בבראשית 1:1-3", "תהילים 23:1")
  for (const m of text.matchAll(HEBREW_BOOK_RE)) {
    if (m.index === undefined) continue;
    const rawBook = m[1].trim();
    const parts = rawBook.split(/\s+/);
    let matchedBook: string | null = null;
    let matchedRawPrefix = rawBook;
    // Try full phrase first, then drop leading non-book words (e.g. "כמו בראשית")
    for (let i = 0; i < parts.length; i += 1) {
      const candidate = parts.slice(i).join(' ');
      const book = resolveHebrewBook(candidate);
      if (book) {
        matchedBook = book;
        matchedRawPrefix = candidate;
        break;
      }
    }
    if (!matchedBook) continue;

    const fullMatch = m[0];
    const bookOffset = fullMatch.indexOf(matchedRawPrefix);
    const adjStart = m.index + (bookOffset > 0 ? bookOffset : 0);
    const end = m.index + fullMatch.length;
    if (overlapsExisting(spans, adjStart, end)) continue;

    const ch = Number(normalizeDigits(m[2]));
    const vs = Number(normalizeDigits(m[3]));
    const endVs = m[4] ? Number(normalizeDigits(m[4])) : null;
    if (ch < 1 || vs < 1) continue;
    const rangeSuffix = endVs && endVs > vs ? `-${endVs}` : '';
    const trimmedRaw = fullMatch.slice(bookOffset > 0 ? bookOffset : 0).trim();
    spans.push({
      rawCitation: trimmedRaw,
      normalizedCitation: `${matchedBook} ${ch}:${vs}${rangeSuffix}`,
      startIndex: adjStart,
      endIndex: end,
    });
  }

  // 3. Dharmic, Eastern & 1 Enoch citations
  for (const m of text.matchAll(DHARMIC_EASTERN_RE)) {
    if (m.index === undefined) continue;
    const start = m.index;
    const end = start + m[0].length;
    if (overlapsExisting(spans, start, end)) continue;
    const raw = m[0].trim();
    spans.push({
      rawCitation: raw,
      normalizedCitation: raw.replace(/\s+/g, ' ').replace(/\s*[-–—]\s*/, '-'),
      startIndex: start,
      endIndex: end,
    });
  }

  // 4. Bible, Torah, Talmud/Mishnah citations validated via shared parseCitation()
  for (const m of text.matchAll(GENERAL_BOOK_RE)) {
    if (m.index === undefined) continue;
    const raw = m[0].trim();
    const start = m.index;
    const end = start + m[0].length;
    if (overlapsExisting(spans, start, end)) continue;

    // Trim leading non-book sentence starters like "In Genesis 1:1" or "See John 3:16"
    const candidates = [raw];
    const parts = raw.split(/\s+/);
    if (parts.length >= 3) {
      candidates.push(parts.slice(1).join(' '));
    }
    if (parts.length >= 4) {
      candidates.push(parts.slice(2).join(' '));
    }

    let matchedCandidate: string | null = null;
    for (const cand of candidates) {
      // Strip optional verse range suffix only when validating the book+chapter:verse via parseCitation()
      const baseCand = cand.replace(/\s*[-–—]\s*\d{1,3}$/, '');
      if (parseCitation(baseCand).length > 0) {
        matchedCandidate = cand;
        break;
      }
    }
    if (!matchedCandidate) continue;

    const offset = raw.length - matchedCandidate.length;
    const adjStart = start + offset;
    if (overlapsExisting(spans, adjStart, end)) continue;

    spans.push({
      rawCitation: matchedCandidate,
      normalizedCitation: matchedCandidate.replace(/\s+/g, ' ').replace(/\s*[-–—]\s*/, '-'),
      startIndex: adjStart,
      endIndex: end,
    });
  }

  spans.sort((a, b) => a.startIndex - b.startIndex);
  const quotes = extractQuotes(text);

  const seen = new Set<string>();
  const deduped: ExtractedCitation[] = [];

  for (const span of spans) {
    const claimedQuote = nearestQuote(text, span, quotes);
    const dedupeKey = `${span.normalizedCitation.toLowerCase()}::${(claimedQuote ?? '').toLowerCase()}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    deduped.push({
      rawCitation: span.rawCitation,
      normalizedCitation: span.normalizedCitation,
      claimedQuote,
      contextSnippet: buildContextSnippet(text, span.startIndex, span.endIndex),
      startIndex: span.startIndex,
      endIndex: span.endIndex,
    });
  }

  const truncated = deduped.length > MAX_AUDIT_CITATIONS;
  return {
    extracted: deduped.slice(0, MAX_AUDIT_CITATIONS),
    truncated,
  };
}

export async function auditText(text: string): Promise<TextAuditResult> {
  const { extracted, truncated } = extractCitationsFromText(text);

  const items: TextAuditItem[] = await Promise.all(
    extracted.map(async (entry) => {
      const verified = await verifyCitation(entry.normalizedCitation, entry.claimedQuote ?? undefined);
      return {
        rawCitation: entry.rawCitation,
        citation: verified.citation,
        verdict: verified.verdict,
        resolvedPassageKey: verified.resolvedPassageKey,
        resolvedPassageKeys: verified.resolvedPassageKeys,
        verseRange: verified.verseRange,
        url: verified.resolvedPassageKey ? passageWebUrl(verified.resolvedPassageKey) : null,
        reference: verified.reference,
        textId: verified.textId,
        originalText: verified.originalText,
        primaryTranslation: verified.primaryTranslation,
        matchedTranslationName: verified.matchedTranslationName,
        claimedQuote: verified.claimedQuote,
        contextSnippet: entry.contextSnippet,
        substringMatch: verified.substringMatch,
        tokenOverlap: verified.tokenOverlap,
        zeroProse: true,
      };
    })
  );

  const corporaSet = new Set<string>();
  let verifiedExact = 0;
  let verifiedParaphrase = 0;
  let mismatch = 0;
  let citationOnly = 0;
  let notFound = 0;

  for (const item of items) {
    if (item.textId) corporaSet.add(item.textId);
    switch (item.verdict) {
      case 'verified_exact':
        verifiedExact += 1;
        break;
      case 'verified_paraphrase':
        verifiedParaphrase += 1;
        break;
      case 'mismatch':
        mismatch += 1;
        break;
      case 'citation_verified_no_quote':
        citationOnly += 1;
        break;
      case 'citation_not_found':
        notFound += 1;
        break;
    }
  }

  return {
    summary: {
      totalCitations: items.length,
      verifiedExact,
      verifiedParaphrase,
      mismatch,
      citationOnly,
      notFound,
      corporaTouched: [...corporaSet],
    },
    items,
    truncated,
    zeroProse: true,
  };
}
