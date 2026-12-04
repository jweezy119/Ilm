import type { TextId } from '@ilm/shared';

export interface CuratedWorldJourney {
  slug: string;
  title: string;
  blurb: string;
  corpora: TextId[];
  passageKeys: string[];
}

/**
 * Five zero-prose comparative reading paths spanning Abrahamic and
 * Dharmic / Eastern corpora. Every stop is a verified primary-source key.
 */
export const CURATED_WORLD_JOURNEYS: readonly CuratedWorldJourney[] = [
  {
    slug: 'compassion-and-non-retaliation',
    title: 'Compassion & Non-Retaliation',
    blurb: 'How six traditions confront hatred, anger, and the impulse to retaliate.',
    corpora: ['quran', 'torah', 'nt', 'gita', 'dhammapada', 'tao'],
    passageKeys: [
      'torah:Leviticus:19:18',
      'nt:Matthew:5:44',
      'quran:41:1:34',
      'gita:bhagavad-gita:12:13',
      'dhammapada:dhammapada:1:5',
      'tao:tao-te-ching:63:1',
    ],
  },
  {
    slug: 'light-and-origins',
    title: 'Light & Origins',
    blurb: 'Opening words on light, logos, radiance, and the nameless beginning.',
    corpora: ['torah', 'nt', 'quran', 'gita', 'tao'],
    passageKeys: [
      'torah:Genesis:1:3',
      'nt:John:1:4',
      'quran:24:1:35',
      'gita:bhagavad-gita:15:12',
      'tao:tao-te-ching:1:1',
    ],
  },
  {
    slug: 'restraint-and-inner-peace',
    title: 'Restraint & Inner Peace',
    blurb: 'Detachment from anxiety, action without clinging, and stillness of mind.',
    corpora: ['ot', 'nt', 'quran', 'gita', 'dhammapada', 'tao'],
    passageKeys: [
      'ot:Ecclesiastes:3:1',
      'nt:Matthew:6:25',
      'quran:13:1:28',
      'gita:bhagavad-gita:2:47',
      'dhammapada:dhammapada:1:1',
      'tao:tao-te-ching:16:1',
    ],
  },
  {
    slug: 'justice-for-the-vulnerable',
    title: 'Justice for the Vulnerable',
    blurb: 'Primary texts on the orphan, the stranger, and giving without show.',
    corpora: ['torah', 'ot', 'nt', 'quran', 'gita'],
    passageKeys: [
      'torah:Deuteronomy:10:18',
      'ot:Isaiah:1:17',
      'nt:James:1:27',
      'quran:90:1:12',
      'gita:bhagavad-gita:17:20',
    ],
  },
  {
    slug: 'humility-and-speech',
    title: 'Humility & Guarded Speech',
    blurb: 'Gentle answers, walking softly, and restraint of the tongue across traditions.',
    corpora: ['ot', 'quran', 'dhammapada', 'tao', 'gita'],
    passageKeys: [
      'ot:Proverbs:15:1',
      'quran:25:1:63',
      'dhammapada:dhammapada:17:223',
      'tao:tao-te-ching:8:1',
      'gita:bhagavad-gita:16:2',
    ],
  },
];
