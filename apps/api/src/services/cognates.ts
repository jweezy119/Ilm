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
  {
    arabicRoot: 'ق-ر-أ',
    hebrewRoot: 'ק-ר-א',
    gloss: 'read, recite, call out',
    arabicForm: 'قرآن',
    hebrewForm: 'מקרא',
    arabicPatterns: ['قرا', 'قران', 'يقرا', 'اقرا', 'قاري'],
    hebrewPatterns: ['קרא', 'מקרא', 'יקרא', 'קורא'],
  },
  {
    arabicRoot: 'س-م-ع',
    hebrewRoot: 'ש-מ-ע',
    gloss: 'hear, listen, obey',
    arabicForm: 'سمع',
    hebrewForm: 'שמע',
    arabicPatterns: ['سمع', 'سميع', 'يسمع', 'اسمع', 'مستمع'],
    hebrewPatterns: ['שמע', 'ישמע', 'שומע', 'שמועה'],
  },
  {
    arabicRoot: 'ب-ر-أ',
    hebrewRoot: 'ב-ר-א',
    gloss: 'create, bring into being',
    arabicForm: 'بارئ',
    hebrewForm: 'ברא',
    arabicPatterns: ['برا', 'باري', 'بري', 'برية'],
    hebrewPatterns: ['ברא', 'בורא', 'בריאה', 'נברא'],
  },
  {
    arabicRoot: 'ك-ف-ر',
    hebrewRoot: 'כ-פ-ר',
    gloss: 'cover, conceal (Ar.) / atone, expiate (Heb. & Ar. كفارة)',
    arabicForm: 'كفارة',
    hebrewForm: 'כפרה',
    arabicPatterns: ['كفر', 'كفارة', 'كفاره', 'يكفر', 'كافر'],
    hebrewPatterns: ['כפר', 'כפרה', 'כיפור', 'כפור', 'יכפר'],
  },
  {
    arabicRoot: 'ص-و-م',
    hebrewRoot: 'צ-ו-ם',
    gloss: 'fast, abstain',
    arabicForm: 'صوم',
    hebrewForm: 'צום',
    arabicPatterns: ['صوم', 'صيام', 'صائم', 'يصوم'],
    hebrewPatterns: ['צום', 'צומות', 'יצום', 'צמים'],
  },
  {
    arabicRoot: 'ح-ر-م',
    hebrewRoot: 'ח-ר-ם',
    gloss: 'sacred, consecrated, forbidden',
    arabicForm: 'حرام',
    hebrewForm: 'חרם',
    arabicPatterns: ['حرم', 'حرام', 'محرم', 'حرمت', 'احرم'],
    hebrewPatterns: ['חרם', 'החרים', 'מוחרם'],
  },
  {
    arabicRoot: 'م-و-ت',
    hebrewRoot: 'מ-ו-ת',
    gloss: 'death, die',
    arabicForm: 'موت',
    hebrewForm: 'מוות',
    arabicPatterns: ['موت', 'ميت', 'يموت', 'امات', 'موتا'],
    hebrewPatterns: ['מות', 'מוות', 'מתים', 'ימות'],
  },
  {
    arabicRoot: 'ي-و-م',
    hebrewRoot: 'י-ו-ם',
    gloss: 'day, appointed time',
    arabicForm: 'يوم',
    hebrewForm: 'יום',
    arabicPatterns: ['يوم', 'ايام', 'يومئذ', 'يوما'],
    hebrewPatterns: ['יום', 'ימים', 'היום', 'יומם'],
  },
  {
    arabicRoot: 'د-ي-ن',
    hebrewRoot: 'ד-י-ן',
    gloss: 'judgment, law, reckoning',
    arabicForm: 'دين',
    hebrewForm: 'דין',
    arabicPatterns: ['دين', 'الدين', 'يدين', 'مدين'],
    hebrewPatterns: ['דין', 'דיין', 'ידין', 'מדינה'],
  },
  {
    arabicRoot: 'ن-ف-س',
    hebrewRoot: 'נ-פ-ש',
    gloss: 'soul, self, breath of life',
    arabicForm: 'نفس',
    hebrewForm: 'נפש',
    arabicPatterns: ['نفس', 'انفس', 'نفوس', 'نفسه', 'نفسا'],
    hebrewPatterns: ['נפש', 'נפשות', 'נפשו', 'נפשי'],
  },
  {
    arabicRoot: 'س-م-و',
    hebrewRoot: 'ש-מ-י-ם',
    gloss: 'heaven, sky, height',
    arabicForm: 'سماء',
    hebrewForm: 'שמים',
    arabicPatterns: ['سماء', 'سموات', 'سماوات', 'السماء'],
    hebrewPatterns: ['שמים', 'השמים', 'שמי'],
  },
  {
    arabicRoot: 'أ-ر-ض',
    hebrewRoot: 'א-ר-ץ',
    gloss: 'earth, land',
    arabicForm: 'أرض',
    hebrewForm: 'ארץ',
    arabicPatterns: ['ارض', 'الارض', 'اراضي'],
    hebrewPatterns: ['ארץ', 'הארץ', 'ארצות'],
  },
  {
    arabicRoot: 'ش-ه-د',
    hebrewRoot: 'ש-ה-ד',
    gloss: 'witness, testify (Aramaic סהד / Hebrew שהד)',
    arabicForm: 'شاهد',
    hebrewForm: 'שהד',
    arabicPatterns: ['شهد', 'شاهد', 'شهادة', 'شهيد', 'يشهد'],
    hebrewPatterns: ['שהד', 'סהד', 'סהדותא', 'שהדות'],
  },
  {
    arabicRoot: 'ب-ي-ت',
    hebrewRoot: 'ב-י-ת',
    gloss: 'house, dwelling, sanctuary',
    arabicForm: 'بيت',
    hebrewForm: 'בית',
    arabicPatterns: ['بيت', 'بيوت', 'البيت', 'بيتا'],
    hebrewPatterns: ['בית', 'בתים', 'הבית', 'ביתו'],
  },
  {
    arabicRoot: 'ع-ي-ن',
    hebrewRoot: 'ע-י-ן',
    gloss: 'eye, spring of water',
    arabicForm: 'عين',
    hebrewForm: 'עין',
    arabicPatterns: ['عين', 'اعين', 'عيون', 'عينان'],
    hebrewPatterns: ['עין', 'עינים', 'עיניו', 'מעין'],
  },
  {
    arabicRoot: 'د-م',
    hebrewRoot: 'ד-ם',
    gloss: 'blood',
    arabicForm: 'دم',
    hebrewForm: 'דם',
    arabicPatterns: ['دم', 'دماء', 'الدم', 'دما'],
    hebrewPatterns: ['דם', 'דמים', 'הדם', 'דמו'],
  },
  {
    arabicRoot: 'ق-ت-ل',
    hebrewRoot: 'ק-ט-ל',
    gloss: 'slay, kill',
    arabicForm: 'قتل',
    hebrewForm: 'קטל',
    arabicPatterns: ['قتل', 'يقتل', 'قتال', 'مقتول', 'قاتل'],
    hebrewPatterns: ['קטל', 'יקטל', 'קטיל', 'קטלא'],
  },
  {
    arabicRoot: 'س-أ-ل',
    hebrewRoot: 'ש-א-ל',
    gloss: 'ask, inquire, petition',
    arabicForm: 'سؤال',
    hebrewForm: 'שאלה',
    arabicPatterns: ['سال', 'سوال', 'يسال', 'سائل', 'مسئول'],
    hebrewPatterns: ['שאל', 'שאלה', 'ישאל', 'שואל'],
  },
  {
    arabicRoot: 'ع-ل-ي',
    hebrewRoot: 'ע-ל-ה',
    gloss: 'ascend, high, Most High',
    arabicForm: 'علي',
    hebrewForm: 'עליון',
    arabicPatterns: ['علي', 'اعلى', 'تعالى', 'عالي', 'عليون'],
    hebrewPatterns: ['עלה', 'עליון', 'מעלה', 'עליה'],
  },
  {
    arabicRoot: 'ف-ت-ح',
    hebrewRoot: 'פ-ת-ח',
    gloss: 'open, opening, gate',
    arabicForm: 'فتح',
    hebrewForm: 'פתח',
    arabicPatterns: ['فتح', 'فاتحة', 'يفتح', 'مفتاح', 'فتاح'],
    hebrewPatterns: ['פתח', 'יפתח', 'מפתח', 'פותח'],
  },
  {
    arabicRoot: 'ز-ر-ع',
    hebrewRoot: 'ז-ר-ע',
    gloss: 'sow, seed, offspring',
    arabicForm: 'زرع',
    hebrewForm: 'זרע',
    arabicPatterns: ['زرع', 'يزرع', 'زارع', 'زراعة'],
    hebrewPatterns: ['זרע', 'יזרע', 'זורע', 'זרעו'],
  },
  {
    arabicRoot: 'ن-و-ر',
    hebrewRoot: 'נ-ו-ר',
    gloss: 'light, lamp, fire (Aramaic נור / Hebrew נר)',
    arabicForm: 'نور',
    hebrewForm: 'נור',
    arabicPatterns: ['نور', 'انوار', 'منير', 'نار'],
    hebrewPatterns: ['נור', 'נורא', 'מנורה', 'נרות'],
  },
  {
    arabicRoot: 'ت-و-ب',
    hebrewRoot: 'ש-ו-ב',
    gloss: 'return, repent (Aramaic תוב / Hebrew שוב)',
    arabicForm: 'توبة',
    hebrewForm: 'תשובה',
    arabicPatterns: ['توب', 'توبة', 'توبه', 'تواب', 'يتوب', 'تاب'],
    hebrewPatterns: ['שוב', 'תשובה', 'תוב', 'ישוב', 'שבים'],
  },
  {
    arabicRoot: 'ج-ب-ر',
    hebrewRoot: 'ג-ב-ר',
    gloss: 'might, strength, mighty',
    arabicForm: 'جبار',
    hebrewForm: 'גבור',
    arabicPatterns: ['جبر', 'جبار', 'جبروت', 'جبريل'],
    hebrewPatterns: ['גבר', 'גבור', 'גבורה', 'גבריאל'],
  },
];

export function getAllSemiticCognates(): readonly SemiticCognate[] {
  return COGNATES.map(({ arabicRoot, hebrewRoot, gloss, arabicForm, hebrewForm }) => ({
    arabicRoot,
    hebrewRoot,
    gloss,
    arabicForm,
    hebrewForm,
  }));
}

export function findSemiticCognates(foldedWord: string, script: 'arabic' | 'hebrew'): SemiticCognate[] {
  const normalized = fold(foldedWord);
  if (!normalized || normalized.length < 2) return [];
  const matches: SemiticCognate[] = [];
  for (const row of COGNATES) {
    const patterns = script === 'arabic' ? row.arabicPatterns : row.hebrewPatterns;
    const matched = patterns.some((p) => {
      const fp = fold(p);
      if (!fp) return false;
      return fp.length <= 2 ? normalized === fp : normalized.includes(fp);
    });
    if (matched) {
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
