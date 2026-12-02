/**
 * Published reference notes for archaic English words whose 1611 KJV / classical
 * translation sense differs sharply from modern English usage.
 *
 * Strictly reference lexicography (zero generated commentary), resolved in 0ms
 * and shown alongside modern dictionary entries when a reader taps a word.
 */

import type { LexiconEntry } from './lexicon';

const ARCHAIC_SENSES: Record<string, { pos: string; sense: string; note?: string }> = {
  suffer: { pos: 'verb', sense: 'To allow, permit, or leave unhindered (archaic; e.g., "suffer little children to come unto me").' },
  charity: { pos: 'noun', sense: 'Love, benevolence, or agape (Greek ἀγάπη), broader than almsgiving in 17th-century English.' },
  quick: { pos: 'adjective', sense: 'Living, alive (archaic; e.g., "the quick and the dead").' },
  conversation: { pos: 'noun', sense: 'Manner of life, conduct, or behaviour rather than spoken dialogue.' },
  prevent: { pos: 'verb', sense: 'To go before, precede, or anticipate (from Latin praevenire).' },
  let: { pos: 'verb', sense: 'To hinder, restrain, or obstruct (archaic homonym alongside "to permit").' },
  meat: { pos: 'noun', sense: 'Food in general, especially grain or solid nourishment, not solely animal flesh.' },
  careful: { pos: 'adjective', sense: 'Anxious, full of worry or solicitude (e.g., "be careful for nothing").' },
  firmament: { pos: 'noun', sense: 'The vault or expanse of the sky (translating Hebrew רָקִיעַ, raqia).' },
  virtue: { pos: 'noun', sense: 'Power, strength, or efficacy (translating Greek δύναμις), in addition to moral excellence.' },
  bowels: { pos: 'noun', sense: 'Seat of deep compassion, tender mercy, or inward affection (translating Hebrew רַחֲמִים / Greek σπλάγχνα).' },
  ghost: { pos: 'noun', sense: 'Spirit or breath of life (Old English gāst; e.g., "give up the ghost").' },
  publican: { pos: 'noun', sense: 'A tax collector employed under Roman administration (Latin publicanus).' },
  reins: { pos: 'noun', sense: 'The kidneys, understood in ancient idiom as the seat of conscience and inward inclination.' },
  strait: { pos: 'adjective', sense: 'Narrow, tight, or constricted (distinct from "straight"; e.g., "strait is the gate").' },
  tempt: { pos: 'verb', sense: 'To test, prove, or put to trial, not necessarily to entice toward evil.' },
  peculiar: { pos: 'adjective', sense: 'Belonging exclusively to one owner; a treasured possession (Latin peculium).' },
  wist: { pos: 'verb', sense: 'Knew (past tense of archaic verb "wit", to know).' },
  wrought: { pos: 'verb', sense: 'Worked, fashioned, or accomplished (archaic past participle of "work").' },
  verily: { pos: 'adverb', sense: 'Truly, certainly, in truth (translating Hebrew/Greek ἀμήν, amen).' },
  begat: { pos: 'verb', sense: 'Fathered, brought into being (archaic past tense of "beget").' },
  cleave: { pos: 'verb', sense: 'To cling closely or adhere firmly; also (homonym) to split apart.' },
  froward: { pos: 'adjective', sense: 'Perverse, obstinate, or habitually contrary.' },
  hearken: { pos: 'verb', sense: 'To listen attentively and heed.' },
  longsuffering: { pos: 'noun', sense: 'Patient endurance under provocation or delay; forbearance.' },
  propitiation: { pos: 'noun', sense: 'Atoning sacrifice or means of reconciliation (Greek ἱλασμός).' },
  shew: { pos: 'verb', sense: 'Archaic spelling of "show".' },
  tabernacle: { pos: 'noun', sense: 'A tent, dwelling, or portable sanctuary (Hebrew מִשְׁכָּן, mishkan).' },
  trespass: { pos: 'noun', sense: 'Offence, transgression, or violation of a boundary or duty.' },
  vain: { pos: 'adjective', sense: 'Empty, worthless, or without substance (distinct from mere conceit).' },
};

export function lookupArchaicEnglish(word: string): LexiconEntry | null {
  const key = word.toLowerCase();
  const hit = ARCHAIC_SENSES[key];
  if (!hit) return null;
  return {
    headword: key,
    lexicon: 'KJV / Classical Scripture Glossary',
    language: 'english',
    transliteration: null,
    strongNumber: null,
    morphology: hit.pos,
    senses: [{ definition: hit.sense }],
    source: 'Public-domain 1611 KJV / Oxford historical senses',
  };
}
