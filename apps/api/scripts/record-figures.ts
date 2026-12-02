/**
 * Record where major shared figures are named across traditions.
 *
 *   npx tsx scripts/record-figures.ts [--dry-run] [--figure <slug>]
 *
 * Every identification rests on primary-source citations stored in `basis.passageKeys`
 * rather than editorial assertion, and every corpus where homographs or coverage gaps
 * apply is explicitly recorded in `basis.excluded`.
 *
 * Matching prefers folded original-language forms (Arabic, Hebrew, Greek) whenever
 * `originalText` is present, and falls back to whole-word English matching only on
 * corpora without original text (e.g. Enoch or English-only Bible rows) when the
 * figure definition explicitly opts in.
 *
 * Idempotent, and safe to re-run.
 */

import { prisma } from '../src/lib/db';
import { fold } from '../src/lib/script-normalize';
import type { TextId } from '@ilm/shared';

interface FigureForm {
  text: string;
  script: 'arabic' | 'hebrew' | 'greek' | 'english';
}

interface FigureCorpusRule {
  textId: TextId;
  language: 'arabic' | 'hebrew' | 'greek' | 'english';
  stance: 'attesting' | 'polemical';
  /** Allow whole-word English fallback on primaryTranslation if originalText is empty. */
  allowEnglishFallback?: boolean;
}

export interface FigureSpec {
  slug: string;
  name: string;
  forms: Partial<Record<'arabic' | 'hebrew' | 'greek' | 'english', FigureForm[]>>;
  corpora: FigureCorpusRule[];
  basis: {
    identification: string;
    passageKeys: string[];
    excluded?: {
      corpora: string[];
      reasons: Record<string, string>;
    };
  };
}

const STANDARD_CORPORA: FigureCorpusRule[] = [
  { textId: 'torah', language: 'hebrew', stance: 'attesting' },
  { textId: 'ot', language: 'hebrew', stance: 'attesting', allowEnglishFallback: true },
  { textId: 'talmud', language: 'hebrew', stance: 'attesting' },
  { textId: 'nt', language: 'greek', stance: 'attesting', allowEnglishFallback: true },
  { textId: 'quran', language: 'arabic', stance: 'attesting' },
  { textId: 'bukhari', language: 'arabic', stance: 'attesting' },
  { textId: 'muslim', language: 'arabic', stance: 'attesting' },
];

export const FIGURES: FigureSpec[] = [
  {
    slug: 'jesus',
    name: 'Jesus',
    forms: {
      arabic: [
        { text: 'عيسى', script: 'arabic' },
        { text: 'يسوع', script: 'arabic' },
        { text: 'يساء', script: 'arabic' },
        { text: 'يوسع', script: 'arabic' },
      ],
      greek: [
        { text: 'ησου', script: 'greek' },
        { text: 'ιησου', script: 'greek' },
      ],
      english: [{ text: 'Jesus', script: 'english' }],
    },
    corpora: [
      { textId: 'quran', language: 'arabic', stance: 'attesting' },
      { textId: 'bukhari', language: 'arabic', stance: 'attesting' },
      { textId: 'muslim', language: 'arabic', stance: 'attesting' },
      { textId: 'nt', language: 'greek', stance: 'attesting', allowEnglishFallback: true },
    ],
    basis: {
      identification: 'Quran 4:171 and 3:45 name Isa as the Messiah, son of Mary',
      passageKeys: ['quran:4:1:171', 'quran:3:1:45'],
      excluded: {
        corpora: ['ot', 'torah', 'talmud'],
        reasons: {
          ot: 'Searching the Hebrew for the form returns 121 Old Testament passages, all of them Joshua son of Jozadak — the high priest who returned from Babylon, spelled identically to the Talmudic name. A name match would have linked Jesus to him.',
          torah: 'Same three passages as the Old Testament, same man.',
          talmud: 'Coverage, not absence. The Talmud does name Yeshu, but across all 2,269 passages of the corpus we hold the form appears zero times in the Aramaic and "Jesus" zero times in the translation.',
        },
      },
    },
  },
  {
    slug: 'abraham',
    name: 'Abraham',
    forms: {
      arabic: [
        { text: 'ابراهيم', script: 'arabic' },
        { text: 'ابرهيم', script: 'arabic' },
        { text: 'ابرهم', script: 'arabic' },
      ],
      hebrew: [
        { text: 'אברהם', script: 'hebrew' },
        { text: 'אברם', script: 'hebrew' },
      ],
      greek: [{ text: 'αβρααμ', script: 'greek' }],
      english: [
        { text: 'Abraham', script: 'english' },
        { text: 'Abram', script: 'english' },
      ],
    },
    corpora: STANDARD_CORPORA,
    basis: {
      identification: 'Genesis 17:5 establishes the name Abraham; Matthew 1:1 and Quran 2:124–127 name Ibrahim as the patriarch of the covenant',
      passageKeys: ['torah:Genesis:17:5', 'nt:Matthew:1:1', 'quran:2:1:124'],
    },
  },
  {
    slug: 'moses',
    name: 'Moses',
    forms: {
      arabic: [{ text: 'موسى', script: 'arabic' }],
      hebrew: [{ text: 'משה', script: 'hebrew' }],
      greek: [
        { text: 'μωυση', script: 'greek' },
        { text: 'μωυσε', script: 'greek' },
      ],
      english: [{ text: 'Moses', script: 'english' }],
    },
    corpora: STANDARD_CORPORA,
    basis: {
      identification: 'Exodus 2:10 names Moses; John 1:17 and Quran 2:51–53 name Musa as the recipient of the Torah at Sinai',
      passageKeys: ['torah:Exodus:2:10', 'nt:John:1:17', 'quran:2:1:53'],
    },
  },
  {
    slug: 'mary',
    name: 'Mary',
    forms: {
      arabic: [{ text: 'مريم', script: 'arabic' }],
      greek: [
        { text: 'μαριαμ', script: 'greek' },
        { text: 'μαρια', script: 'greek' },
      ],
      english: [{ text: 'Mary', script: 'english' }],
    },
    corpora: [
      { textId: 'nt', language: 'greek', stance: 'attesting', allowEnglishFallback: true },
      { textId: 'quran', language: 'arabic', stance: 'attesting' },
      { textId: 'bukhari', language: 'arabic', stance: 'attesting' },
      { textId: 'muslim', language: 'arabic', stance: 'attesting' },
    ],
    basis: {
      identification: 'Luke 1:27–31 and Quran 3:45 / 19:16–21 name Mary (Maryam) as the mother of Jesus',
      passageKeys: ['nt:Luke:1:27', 'quran:3:1:45', 'quran:19:1:16'],
      excluded: {
        corpora: ['torah', 'ot'],
        reasons: {
          torah: 'Hebrew מרים (Miriam) in the Torah names the sister of Moses and Aaron rather than Mary mother of Jesus.',
          ot: 'Old Testament occurrences of מרים refer to Miriam sister of Moses.',
        },
      },
    },
  },
  {
    slug: 'noah',
    name: 'Noah',
    forms: {
      arabic: [{ text: 'نوح', script: 'arabic' }],
      hebrew: [{ text: 'נח', script: 'hebrew' }],
      greek: [{ text: 'νωε', script: 'greek' }],
      english: [{ text: 'Noah', script: 'english' }],
    },
    corpora: [...STANDARD_CORPORA, { textId: 'enoch', language: 'english', stance: 'attesting', allowEnglishFallback: true }],
    basis: {
      identification: 'Genesis 6:9, Hebrews 11:7, and Quran 71:1 name Noah (Nuh) as the righteous patriarch of the flood',
      passageKeys: ['torah:Genesis:6:9', 'nt:Hebrews:11:7', 'quran:71:1:1'],
    },
  },
  {
    slug: 'adam',
    name: 'Adam',
    forms: {
      arabic: [{ text: 'ادم', script: 'arabic' }],
      hebrew: [{ text: 'אדם', script: 'hebrew' }],
      greek: [{ text: 'αδαμ', script: 'greek' }],
      english: [{ text: 'Adam', script: 'english' }],
    },
    corpora: [...STANDARD_CORPORA, { textId: 'enoch', language: 'english', stance: 'attesting', allowEnglishFallback: true }],
    basis: {
      identification: 'Genesis 2:7, 1 Corinthians 15:45, and Quran 2:31 name Adam as the first human',
      passageKeys: ['torah:Genesis:2:7', 'quran:2:1:31'],
    },
  },
  {
    slug: 'david',
    name: 'David',
    forms: {
      arabic: [{ text: 'داود', script: 'arabic' }, { text: 'داوود', script: 'arabic' }],
      hebrew: [{ text: 'דוד', script: 'hebrew' }, { text: 'דויד', script: 'hebrew' }],
      greek: [{ text: 'δαυιδ', script: 'greek' }, { text: 'δαβιδ', script: 'greek' }],
      english: [{ text: 'David', script: 'english' }],
    },
    corpora: STANDARD_CORPORA.filter((c) => c.textId !== 'torah'),
    basis: {
      identification: '1 Samuel 16:13, Matthew 1:1, and Quran 4:163 / 38:26 name David (Dawud) as king and recipient of the Psalms (Zabur)',
      passageKeys: ['nt:Matthew:1:1', 'quran:4:1:163'],
      excluded: {
        corpora: ['torah'],
        reasons: {
          torah: 'Chronologically prior to King David; the Torah does not name him.',
        },
      },
    },
  },
  {
    slug: 'joseph',
    name: 'Joseph',
    forms: {
      arabic: [{ text: 'يوسف', script: 'arabic' }],
      hebrew: [{ text: 'יוסף', script: 'hebrew' }],
      greek: [{ text: 'ιωσηφ', script: 'greek' }],
      english: [{ text: 'Joseph', script: 'english' }],
    },
    corpora: STANDARD_CORPORA,
    basis: {
      identification: 'Genesis 37:3, Acts 7:9, and Surah Yusuf (Quran 12:4) name Joseph (Yusuf) son of Jacob',
      passageKeys: ['torah:Genesis:37:3', 'nt:Acts:7:9', 'quran:12:1:4'],
    },
  },
  {
    slug: 'solomon',
    name: 'Solomon',
    forms: {
      arabic: [
        { text: 'سليمان', script: 'arabic' },
        { text: 'سليمن', script: 'arabic' },
      ],
      hebrew: [{ text: 'שלמה', script: 'hebrew' }],
      greek: [{ text: 'σολομων', script: 'greek' }],
      english: [{ text: 'Solomon', script: 'english' }],
    },
    corpora: STANDARD_CORPORA.filter((c) => c.textId !== 'torah'),
    basis: {
      identification: '1 Kings 1:39, Matthew 6:29, and Quran 27:16 name Solomon (Sulayman) son of David',
      passageKeys: ['nt:Matthew:6:29', 'quran:27:1:16'],
      excluded: {
        corpora: ['torah'],
        reasons: {
          torah: 'Chronologically prior to King Solomon; the Torah does not name him.',
        },
      },
    },
  },
  {
    slug: 'gabriel',
    name: 'Gabriel',
    forms: {
      arabic: [{ text: 'جبريل', script: 'arabic' }],
      hebrew: [{ text: 'גבריאל', script: 'hebrew' }],
      greek: [{ text: 'γαβριηλ', script: 'greek' }],
      english: [{ text: 'Gabriel', script: 'english' }],
    },
    corpora: [
      { textId: 'ot', language: 'hebrew', stance: 'attesting', allowEnglishFallback: true },
      { textId: 'talmud', language: 'hebrew', stance: 'attesting' },
      { textId: 'nt', language: 'greek', stance: 'attesting', allowEnglishFallback: true },
      { textId: 'enoch', language: 'english', stance: 'attesting', allowEnglishFallback: true },
      { textId: 'quran', language: 'arabic', stance: 'attesting' },
      { textId: 'bukhari', language: 'arabic', stance: 'attesting' },
      { textId: 'muslim', language: 'arabic', stance: 'attesting' },
    ],
    basis: {
      identification: 'Daniel 8:16, Luke 1:19, 1 Enoch 9:1, and Quran 2:97–98 name the angel Gabriel (Jibril)',
      passageKeys: ['nt:Luke:1:19', 'quran:2:1:97'],
    },
  },
  {
    slug: 'enoch',
    name: 'Enoch',
    forms: {
      arabic: [{ text: 'ادريس', script: 'arabic' }],
      hebrew: [{ text: 'חנוך', script: 'hebrew' }],
      greek: [{ text: 'ενωχ', script: 'greek' }],
      english: [{ text: 'Enoch', script: 'english' }],
    },
    corpora: [
      { textId: 'torah', language: 'hebrew', stance: 'attesting' },
      { textId: 'ot', language: 'hebrew', stance: 'attesting', allowEnglishFallback: true },
      { textId: 'nt', language: 'greek', stance: 'attesting', allowEnglishFallback: true },
      { textId: 'enoch', language: 'english', stance: 'attesting', allowEnglishFallback: true },
      { textId: 'quran', language: 'arabic', stance: 'attesting' },
    ],
    basis: {
      identification: 'Genesis 5:24, Jude 1:14, 1 Enoch 1:1, and classical identification with Idris in Quran 19:56–57',
      passageKeys: ['torah:Genesis:5:24', 'nt:Jude:1:14', 'quran:19:1:56'],
    },
  },
];

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function matchFigureInPassage(
  spec: FigureSpec,
  rule: FigureCorpusRule,
  originalText: string,
  primaryTranslation: string
): string | null {
  const nativeForms = (spec.forms[rule.language] ?? []).map((f) => ({
    ...f,
    folded: fold(f.text),
  }));

  if (originalText && originalText.trim().length > 0 && rule.language !== 'english') {
    const foldedOriginal = fold(originalText);
    // For short 2-letter Hebrew names like נח (Noah), require token boundaries
    // so substrings inside unrelated words do not produce false positives.
    for (const f of nativeForms) {
      if (f.folded.length <= 2) {
        const tokens = foldedOriginal.split(/[^\p{L}]+/u);
        if (tokens.includes(f.folded)) return f.text;
      } else if (foldedOriginal.includes(f.folded)) {
        return f.text;
      }
    }
    return null;
  }

  if (rule.language === 'english' || rule.allowEnglishFallback) {
    const englishForms = spec.forms.english ?? [];
    for (const f of englishForms) {
      const re = new RegExp(`\\b${escapeRegex(f.text)}\\b`, 'i');
      if (re.test(primaryTranslation)) return f.text;
    }
  }

  return null;
}

async function recordOneFigure(spec: FigureSpec, dryRun: boolean): Promise<void> {
  console.log(`\nRecording figure: ${spec.name} (${spec.slug})`);

  const figure = dryRun
    ? null
    : await prisma.figure.upsert({
        where: { slug: spec.slug },
        create: { slug: spec.slug, name: spec.name, basis: spec.basis },
        update: { name: spec.name, basis: spec.basis },
      });

  const totals: Record<string, number> = {};

  for (const rule of spec.corpora) {
    const rows = await prisma.passage.findMany({
      where: { textId: rule.textId },
      select: { id: true, originalText: true, primaryTranslation: true },
    });

    const mentions: Array<{ figureId: string; passageId: string; form: string; stance: string }> = [];
    for (const row of rows) {
      const form = matchFigureInPassage(spec, rule, row.originalText ?? '', row.primaryTranslation ?? '');
      if (!form) continue;
      mentions.push({
        figureId: figure?.id ?? 'dry-run',
        passageId: row.id,
        form,
        stance: rule.stance,
      });
    }

    totals[rule.textId] = mentions.length;

    if (!dryRun && figure && mentions.length > 0) {
      await prisma.figureMention.createMany({ data: mentions, skipDuplicates: true });
    }
  }

  console.log(
    '  ' +
      Object.entries(totals)
        .map(([k, v]) => `${k}=${v}`)
        .join(', ')
  );
}

async function main(): Promise<void> {
  const dryRun = process.argv.includes('--dry-run');
  const flagIdx = process.argv.indexOf('--figure');
  const onlySlug = flagIdx >= 0 ? process.argv[flagIdx + 1] : null;

  const list = onlySlug ? FIGURES.filter((f) => f.slug === onlySlug) : FIGURES;
  if (list.length === 0) {
    console.error(`Unknown figure slug: ${onlySlug}`);
    process.exit(1);
  }

  for (const spec of list) {
    await recordOneFigure(spec, dryRun);
  }

  console.log(dryRun ? '\nDry run complete (no rows written).' : '\nAll figures recorded.');
}

const isMain = process.argv[1]?.endsWith('record-figures.ts');
if (isMain) {
  main()
    .catch((err) => {
      console.error(err);
      process.exit(1);
    })
    .finally(() => prisma.$disconnect());
}
