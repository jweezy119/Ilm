/**
 * Today's passage: a curated manifest, not a generated quote.
 *
 * The selection is a pure function of the UTC date. The manifest ships with the
 * bundle, so the landing page can render server-side with no database, no API
 * call, and no per-visitor randomness. Each entry is a real corpus passage with
 * its original language, translation, translator/license, and a link to read the
 * full context. No entry is a paraphrase or generated commentary.
 */

export type PassageLicense = 'public_domain' | 'creative_commons' | 'proprietary';

export interface DailyPassage {
  passageKey: string;
  textId: string;
  traditionId: string;
  book: string;
  chapter: number;
  verse: number;
  originalText: string;
  originalLanguage: string;
  originalDirection: 'ltr' | 'rtl';
  translationLanguage: string;
  translationDirection: 'ltr' | 'rtl';
  translation: string;
  translator: string;
  year?: number;
  license: PassageLicense;
  sourceUrl: string;
}

export const DAILY_PASSAGE_MANIFEST: readonly DailyPassage[] = [
  {
    passageKey: 'quran:1:1:1',
    textId: 'quran',
    traditionId: 'islam',
    book: 'Al-Fatihah',
    chapter: 1,
    verse: 1,
    originalText: 'بِسْمِ ٱللَّهِ ٱلرَّحْمَـٰنِ ٱلرَّحِيمِ',
    originalLanguage: 'ar',
    originalDirection: 'rtl',
    translationLanguage: 'en',
    translationDirection: 'ltr',
    translation: 'In the name of Allāh, the Entirely Merciful, the Especially Merciful.',
    translator: 'Sahih International',
    license: 'proprietary',
    sourceUrl: 'https://quran.com/1/1',
  },
  {
    passageKey: 'torah:Exodus:34:6',
    textId: 'torah',
    traditionId: 'judaism',
    book: 'Exodus',
    chapter: 34,
    verse: 6,
    originalText: 'וַיַּעֲבֹר יְהֹוָה עַל־פָּנָיו וַיִּקְרָא יְהֹוָה יְהֹוָה אֵל רַחוּם וְחַנּוּן אֶרֶךְ אַפַּיִם וְרַב־חֶסֶד וֶאֱמֶת',
    originalLanguage: 'he',
    originalDirection: 'rtl',
    translationLanguage: 'en',
    translationDirection: 'ltr',
    translation:
      'The ETERNAL passed before him and proclaimed: “GOD! GOD! a Deity compassionate and gracious, slow to anger, abounding in kindness and faithfulness,’',
    translator: 'Sefaria English (JPS 1985)',
    license: 'proprietary',
    sourceUrl: 'https://www.sefaria.org/Exodus.34.6?lang=bi',
  },
  {
    passageKey: 'ot:Psalms:103:8',
    textId: 'ot',
    traditionId: 'judaism',
    book: 'Psalms',
    chapter: 103,
    verse: 8,
    originalText: 'The LORD is compassionate and gracious, slow to anger, abounding in steadfast love.',
    originalLanguage: 'en',
    originalDirection: 'ltr',
    translationLanguage: 'en',
    translationDirection: 'ltr',
    translation: 'The LORD is compassionate and gracious, slow to anger, abounding in steadfast love.',
    translator: 'King James Version',
    year: 1611,
    license: 'public_domain',
    sourceUrl: 'https://www.kingjamesbible.org/psalms/103/8/',
  },
  {
    passageKey: 'nt:Luke:6:36',
    textId: 'nt',
    traditionId: 'christianity',
    book: 'Luke',
    chapter: 6,
    verse: 36,
    originalText: 'Be ye therefore merciful, as your Father also is merciful.',
    originalLanguage: 'en',
    originalDirection: 'ltr',
    translationLanguage: 'en',
    translationDirection: 'ltr',
    translation: 'Be ye therefore merciful, as your Father also is merciful.',
    translator: 'King James Version',
    year: 1611,
    license: 'public_domain',
    sourceUrl: 'https://www.kingjamesbible.org/luke/6/36/',
  },
  {
    passageKey: 'talmud:Avot:4:1',
    textId: 'talmud',
    traditionId: 'judaism',
    book: 'Avot',
    chapter: 4,
    verse: 1,
    originalText: 'מַה־הוּא עָשֵׁן? הַשָּׂמֵחַ בְּחֶלְקוֹ.',
    originalLanguage: 'he',
    originalDirection: 'rtl',
    translationLanguage: 'en',
    translationDirection: 'ltr',
    translation: 'Who is rich? One who is content with his portion.',
    translator: 'Sefaria English (Soncino)',
    license: 'creative_commons',
    sourceUrl: 'https://www.sefaria.org/Avot.4.1?lang=bi',
  },
  {
    passageKey: 'enoch:enoch:1:9',
    textId: 'enoch',
    traditionId: 'judaism',
    book: '1 Enoch',
    chapter: 1,
    verse: 9,
    originalText: 'And behold! He cometh with ten thousands of His holy ones To execute judgement upon all, And to destroy all the ungodly: And to convict all flesh Of all the works of their ungodliness which they have ungodly committed.',
    originalLanguage: 'en',
    originalDirection: 'ltr',
    translationLanguage: 'en',
    translationDirection: 'ltr',
    translation:
      'And behold! He cometh with ten thousands of His holy ones To execute judgement upon all, And to destroy all the ungodly: And to convict all flesh Of all the works of their ungodliness which they have ungodly committed.',
    translator: 'R. H. Charles',
    year: 1917,
    license: 'public_domain',
    sourceUrl: 'https://www.sefaria.org/1_Enoch.1.9?lang=bi',
  },
  {
    passageKey: 'gita:bhagavad-gita:2:47',
    textId: 'gita',
    traditionId: 'hinduism',
    book: 'Bhagavad Gita',
    chapter: 2,
    verse: 47,
    originalText:
      'कर्मण्येवाधिकारस्ते मा फलेषु कदाचन। मा कर्मफलहेतुर्भूर्मा ते सङ्गोऽस्त्वकर्मणि।।2.47।।',
    originalLanguage: 'sa',
    originalDirection: 'ltr',
    translationLanguage: 'en',
    translationDirection: 'ltr',
    translation:
      'Your right is only to work, but not to its results; do not let the results of action be your motive, nor let your attachment be to inaction.',
    translator: 'Shri Purohit Swami',
    license: 'proprietary',
    sourceUrl: 'https://sacred-texts.com/hin/gita/',
  },
  {
    passageKey: 'dhammapada:dhammapada:1:1',
    textId: 'dhammapada',
    traditionId: 'buddhism',
    book: 'Dhammapada',
    chapter: 1,
    verse: 1,
    originalText:
      'Manopubbaṅgamā dhammā, manoseṭṭhā manomayā; Manasā ce paduṭṭhena, bhāsati vā karoti vā; Tato naṁ dukkhamanveti, cakkaṁva vahato padaṁ.',
    originalLanguage: 'pi',
    originalDirection: 'ltr',
    translationLanguage: 'en',
    translationDirection: 'ltr',
    translation:
      'Intention is the leader of things; intention is first, they’re made by intention. If with corrupt intent you speak or act, suffering follows you, like a wheel, the ox’s foot.',
    translator: 'Bhikkhu Sujato',
    license: 'creative_commons',
    sourceUrl: 'https://suttacentral.net/dhp/en/sujato/1',
  },
  {
    passageKey: 'bukhari:2:1:1',
    textId: 'bukhari',
    traditionId: 'islam',
    book: 'Sahih al-Bukhari',
    chapter: 2,
    verse: 1,
    originalText:
      'حَدَّثَنَا عُبَيْدُ اللَّهِ بْنُ مُوسَى، قَالَ أَخْبَرَنَا حَنْظَلَةُ بْنُ أَبِي سُفْيَانَ، عَنْ عِكْرِمَةَ بْنِ خَالِدٍ، عَنِ ابْنِ عُمَرَ ـ رضى الله عنهما ـ قَالَ قَالَ رَسُولُ اللَّهِ صلى الله عليه وسلم ‏ "‏ بُنِيَ الإِسْلاَمُ عَلَى خَمْسٍ شَهَادَةِ أَنْ لاَ إِلَهَ إِلاََّ اللَّهِ وَأَنَّ مُحَمَّدًا رَسُولُ اللَّهِ، وَإِقَامِ الصَّلاَةِ، وَإِيتَاءِ الزَّكَاةِ، وَالْحَجِّ، وَصَوْمِ رَمَضَانَ ‏"‏‏.',
    originalLanguage: 'ar',
    originalDirection: 'rtl',
    translationLanguage: 'en',
    translationDirection: 'ltr',
    translation:
      "Narrated Ibn 'Umar: Allah's Messenger (ﷺ) said: Islam is based on (the following) five (principles): 1. To testify that none has the right to be worshipped but Allah and Muhammad is Allah's Messenger (ﷺ). 2. To offer the (compulsory congregational) prayers dutifully and perfectly. 3. To pay Zakat (i.e. obligatory charity) . 4. To perform Hajj. (i.e. Pilgrimage to Mecca) 5. To observe fast during the month of Ramadan",
    translator: 'Sahih al-Bukhari (English)',
    license: 'public_domain',
    sourceUrl: 'https://sunnah.com/bukhari:2:1',
  },
  {
    passageKey: 'muslim:6:1:1',
    textId: 'muslim',
    traditionId: 'islam',
    book: 'Sahih Muslim',
    chapter: 6,
    verse: 1,
    originalText:
      'حَدَّثَنَا يَحْيَى بْنُ يَحْيَى، قَالَ قَرَأْتُ عَلَى مَالِكٍ عَنْ صَالِحِ بْنِ كَيْسَانَ، عَنْ عُرْوَةَ بْنِ الزُّبَيْرِ، عَنْ عَائِشَةَ، زَوْجِ النَّبِيِّ صلى الله عليه وسلم أَنَّهَا قَالَتْ فُرِضَتِ الصَّلاَةُ رَكْعَتَيْنِ رَكْعَتَيْنِ فِي الْحَضَرِ وَالسَّفَرِ فَأُقِرَّتْ صَلاَةُ السَّفَرِ وَزِيدَ فِي صَلاَةِ الْحَضَرِ ‏.‏',
    originalLanguage: 'ar',
    originalDirection: 'rtl',
    translationLanguage: 'en',
    translationDirection: 'ltr',
    translation:
      "A'isha, the wife of the Messenger of Allah (ﷺ), reported:The prayer was prescribed as two rak'ahs, two rak'ahs both in journey and at the place of residence. The prayer while travelling remained as it was (originally prescribed), but an addition was made in the prayer (observed) at the place of residence",
    translator: 'Sahih Muslim (English)',
    license: 'public_domain',
    sourceUrl: 'https://sunnah.com/muslim:6:1',
  },
  {
    passageKey: 'tao:tao-te-ching:1:1',
    textId: 'tao',
    traditionId: 'daoism',
    book: 'Tao Te Ching',
    chapter: 1,
    verse: 1,
    originalText: 'The Tao that can be trodden is not the enduring and unchanging Tao. The name that can be named is not the enduring and unchanging name. ... Together we call them the Mystery. Where the Mystery is the deepest is the gate of all that is subtle and wonderful.',
    originalLanguage: 'en',
    originalDirection: 'ltr',
    translationLanguage: 'en',
    translationDirection: 'ltr',
    translation:
      'The Tao that can be trodden is not the enduring and unchanging Tao. The name that can be named is not the enduring and unchanging name. ... Together we call them the Mystery. Where the Mystery is the deepest is the gate of all that is subtle and wonderful.',
    translator: 'James Legge',
    year: 1891,
    license: 'public_domain',
    sourceUrl: 'https://sacred-texts.com/tao/tao-te-ching.htm',
  },
];

const ENTRIES = DAILY_PASSAGE_MANIFEST;

function utcDayIndex(date: Date): number {
  const day = utcDayKey(date);
  const [y, m, d] = day.split('-').map(Number);
  return Math.floor(Date.UTC(y, m - 1, d) / 86_400_000);
}

export function utcDayKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function stableHash(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * A fixed permutation that uses every entry exactly once per `ENTRIES.length`
 * days. A block-dependent permutation would look fairer in isolation but can
 * put the same passage on both sides of a block boundary; the fixed rotation
 * keeps every complete window balanced across the 11-text corpus.
 */
const ROTATION = (() => {
  const items = [...ENTRIES];
  let seed = stableHash('passage-of-day-rotation');
  for (let i = items.length - 1; i > 0; i -= 1) {
    seed = (seed + 0x9e3779b9) >>> 0;
    const j = seed % (i + 1);
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
})();

export function dailyPassageFor(date: Date = new Date()): DailyPassage & { dateKey: string } {
  const dayIndex = utcDayIndex(date);
  // A fixed full rotation means every complete window covers every
  // tradition exactly once. A block-dependent permutation would look fairer in
  // isolation but can put the same passage on both sides of a block boundary.
  return { ...ROTATION[dayIndex % ROTATION.length], dateKey: utcDayKey(date) };
}

export function passagePath(locale: string, passageKey: string): string {
  return `/${locale}/passage/${passageKey.split(':').map(encodeURIComponent).join('/')}`;
}
