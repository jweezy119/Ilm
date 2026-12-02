/**
 * Curated Semitic trilateral root cognates bridging Arabic and Hebrew/Aramaic.
 *
 * Strictly historical Semitic philology (zero generated prose), resolved in 0ms
 * so tapping a root in Arabic or Hebrew surfaces its attested sibling root and
 * links directly to search across the other tradition.
 */

import type { SemiticCognate } from '@ilm/shared';
import { fold } from '../lib/script-normalize';

interface CognateRow extends SemiticCognate {
  /** Folded substrings/stems that indicate this root in Arabic or Hebrew. */
  arabicPatterns: string[];
  hebrewPatterns: string[];
}

const COGNATES: CognateRow[] = [
  {
    arabicRoot: 'س-ل-م',
    hebrewRoot: 'ש-ל-ם',
    gloss: 'peace, wholeness, safety',
    arabicForm: 'سلام',
    hebrewForm: 'שלום',
    arabicPatterns: ['سلم', 'سلام', 'اسلم', 'مسلم', 'سالم'],
    hebrewPatterns: ['שלם', 'שלום', 'השלים'],
  },
  {
    arabicRoot: 'ر-ح-م',
    hebrewRoot: 'ר-ח-ם',
    gloss: 'mercy, compassion, womb',
    arabicForm: 'رحمة',
    hebrewForm: 'רחמים',
    arabicPatterns: ['رحم', 'رحمن', 'رحيم', 'رحمه', 'رحمت'],
    hebrewPatterns: ['רחם', 'רחמים', 'רחום', 'רחמן'],
  },
  {
    arabicRoot: 'ك-ت-ب',
    hebrewRoot: 'כ-ת-ב',
    gloss: 'write, book, scripture',
    arabicForm: 'كتاب',
    hebrewForm: 'כתב',
    arabicPatterns: ['كتب', 'كتاب', 'مكتوب', 'كاتب'],
    hebrewPatterns: ['כתב', 'כתוב', 'מכתב', 'כתבים'],
  },
  {
    arabicRoot: 'ص-ل-و',
    hebrewRoot: 'צ-ל-א',
    gloss: 'prayer, supplication (Aramaic)',
    arabicForm: 'صلاة',
    hebrewForm: 'צלותא',
    arabicPatterns: ['صلو', 'صلا', 'يصلي', 'مصلي'],
    hebrewPatterns: ['צלא', 'צלות'],
  },
  {
    arabicRoot: 'ع-ب-د',
    hebrewRoot: 'ע-ב-ד',
    gloss: 'serve, worship, servant',
    arabicForm: 'عبد',
    hebrewForm: 'עבד',
    arabicPatterns: ['عبد', 'عباد', 'اعبد', 'يعبد', 'معبد'],
    hebrewPatterns: ['עבד', 'עבודה', 'עבדים'],
  },
  {
    arabicRoot: 'م-ل-ك',
    hebrewRoot: 'מ-ל-ך',
    gloss: 'king, sovereignty, dominion',
    arabicForm: 'ملك',
    hebrewForm: 'מלך',
    arabicPatterns: ['ملك', 'مالك', 'ملوك', 'ملكوت'],
    hebrewPatterns: ['מלך', 'מלכות', 'מלכים', 'ממלכה'],
  },
  {
    arabicRoot: 'ن-ب-أ',
    hebrewRoot: 'נ-ב-א',
    gloss: 'prophet, announce, proclaim',
    arabicForm: 'نبي',
    hebrewForm: 'נביא',
    arabicPatterns: ['نبي', 'انبياء', 'نبوة', 'نبا'],
    hebrewPatterns: ['נביא', 'נבואה', 'נביאים'],
  },
  {
    arabicRoot: 'ح-ك-م',
    hebrewRoot: 'ח-כ-ם',
    gloss: 'wisdom, judgment, wise',
    arabicForm: 'حكمة',
    hebrewForm: 'חכמה',
    arabicPatterns: ['حكم', 'حكيم', 'حكمه', 'احكم'],
    hebrewPatterns: ['חכם', 'חכמה', 'חכמים'],
  },
  {
    arabicRoot: 'ص-د-ق',
    hebrewRoot: 'צ-ד-ק',
    gloss: 'righteousness, truth, charity',
    arabicForm: 'صدق',
    hebrewForm: 'צדקה',
    arabicPatterns: ['صدق', 'صادق', 'صديق', 'صدقه'],
    hebrewPatterns: ['צדק', 'צדקה', 'צדיק'],
  },
  {
    arabicRoot: 'ق-د-س',
    hebrewRoot: 'ק-ד-ש',
    gloss: 'holy, sacred, sanctify',
    arabicForm: 'قدوس',
    hebrewForm: 'קדוש',
    arabicPatterns: ['قدس', 'قدوس', 'مقدس'],
    hebrewPatterns: ['קדש', 'קדוש', 'מקדש', 'קדושה'],
  },
  {
    arabicRoot: 'ب-ر-ك',
    hebrewRoot: 'ב-ר-ך',
    gloss: 'bless, blessing',
    arabicForm: 'بركة',
    hebrewForm: 'ברכה',
    arabicPatterns: ['برك', 'مبارك', 'تبارك', 'بركه'],
    hebrewPatterns: ['ברך', 'ברכה', 'ברוך'],
  },
  {
    arabicRoot: 'ر-و-ح',
    hebrewRoot: 'ר-ו-ח',
    gloss: 'spirit, breath, wind',
    arabicForm: 'روح',
    hebrewForm: 'רוח',
    arabicPatterns: ['روح', 'ارواح', 'رياح', 'ريح'],
    hebrewPatterns: ['רוח', 'רוחות'],
  },
  {
    arabicRoot: 'أ-م-ن',
    hebrewRoot: 'א-מ-ן',
    gloss: 'faith, trust, steadfastness',
    arabicForm: 'ايمان',
    hebrewForm: 'אמונה',
    arabicPatterns: ['امن', 'ايمان', 'مومن', 'امين'],
    hebrewPatterns: ['אמן', 'אמונה', 'אמת', 'נאמן'],
  },
  {
    arabicRoot: 'ذ-ك-ر',
    hebrewRoot: 'ז-כ-ר',
    gloss: 'remembrance, mention, recall',
    arabicForm: 'ذكر',
    hebrewForm: 'זכר',
    arabicPatterns: ['ذكر', 'تذكر', 'مذكر', 'اذكر'],
    hebrewPatterns: ['זכר', 'זכרון', 'יזכר'],
  },
  {
    arabicRoot: 'ح-ي-ي',
    hebrewRoot: 'ח-י-ה',
    gloss: 'life, living',
    arabicForm: 'حياة',
    hebrewForm: 'חיים',
    arabicPatterns: ['حي', 'حياة', 'حيوه', 'احيا', 'يحيي'],
    hebrewPatterns: ['חי', 'חיים', 'חיה'],
  },
  {
    arabicRoot: 'ع-ل-م',
    hebrewRoot: 'ע-ל-ם',
    gloss: 'knowledge (Ar.) / eternity, world (Ar. عالم / Heb. עולם)',
    arabicForm: 'عالم',
    hebrewForm: 'עולם',
    arabicPatterns: ['علم', 'عالم', 'عالمين', 'عليم'],
    hebrewPatterns: ['עולם', 'עולמים'],
  },
];

export function findSemiticCognates(foldedWord: string, script: 'arabic' | 'hebrew'): SemiticCognate[] {
  const normalized = fold(foldedWord);
  if (!normalized || normalized.length < 2) return [];
  const matches: SemiticCognate[] = [];
  for (const row of COGNATES) {
    const patterns = script === 'arabic' ? row.arabicPatterns : row.hebrewPatterns;
    if (patterns.some((p) => normalized.includes(fold(p)))) {
      matches.push({
        arabicRoot: row.arabicRoot,
        hebrewRoot: row.hebrewRoot,
        gloss: row.gloss,
        arabicForm: row.arabicForm,
        hebrewForm: row.hebrewForm,
      });
    }
  }
  return matches.slice(0, 3);
}
