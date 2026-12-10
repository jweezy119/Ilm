/**
 * Tokenization for interactive `LookupableText` passages.
 *
 * Whitespace-delimited scripts (Hebrew, Arabic, Greek, Sanskrit, English) keep
 * word-level tokens and preserve whitespace verbatim so line-wrapping and
 * justification behave naturally. Classical Chinese has no spaces between words,
 * so each CJK ideograph becomes its own tappable token while CJK punctuation
 * remains plain text. Devanagari dandas and verse numerals (। ॥ ०-९) are also
 * split out as non-clickable spans so readers tap clean Sanskrit words.
 */

export interface LookupToken {
  text: string;
  clickable: boolean;
}

const CJK_IDEOGRAPH = /[\u4E00-\u9FFF]/;
const DEVANAGARI_MARKER_SPLIT = /([\u0964-\u096F-]+)/;
const DEVANAGARI_LETTER = /[\u0900-\u0963\u0970-\u097F]/;

export function tokenizeLookupableText(text: string): LookupToken[] {
  const tokens: LookupToken[] = [];
  const chunks = text.split(/(\s+)/);

  for (const chunk of chunks) {
    if (!chunk) continue;
    if (chunk.trim() === '') {
      tokens.push({ text: chunk, clickable: false });
      continue;
    }

    if (CJK_IDEOGRAPH.test(chunk)) {
      let plainBuf = '';
      const flushPlain = () => {
        if (plainBuf) {
          tokens.push({ text: plainBuf, clickable: false });
          plainBuf = '';
        }
      };

      for (const ch of chunk) {
        if (CJK_IDEOGRAPH.test(ch)) {
          flushPlain();
          tokens.push({ text: ch, clickable: true });
        } else {
          plainBuf += ch;
        }
      }
      flushPlain();
      continue;
    }

    if (DEVANAGARI_LETTER.test(chunk) || /[\u0964-\u096F]/.test(chunk)) {
      const parts = chunk.split(DEVANAGARI_MARKER_SPLIT);
      for (const part of parts) {
        if (!part) continue;
        tokens.push({
          text: part,
          clickable: DEVANAGARI_LETTER.test(part),
        });
      }
      continue;
    }

    tokens.push({ text: chunk, clickable: true });
  }

  return tokens;
}
