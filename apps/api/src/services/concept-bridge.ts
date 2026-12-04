/**
 * Modern <-> Classical Scriptural Concept Bridge (Zero Prose)
 *
 * Maps modern English psychological, ethical, and philosophical queries
 * (e.g. "burnout", "anxiety", "mindfulness", "nonviolence", "ego") to
 * attested classical vocabulary used across Abrahamic & Dharmic/Eastern
 * translations (KJV 1611, JPS 1917, Sahih International, Legge 1891,
 * Sivananda, Sujato).
 *
 * Strictly deterministic: never generates commentary, only widens lexical
 * retrieval when literal hits are thin, and reports the exact matched term
 * via `widenedVia`.
 */

export interface ConceptBridgeMatch {
  concept: string;
  terms: readonly string[];
}

const CONCEPT_MAP: ReadonlyArray<{
  concept: string;
  triggers: readonly string[];
  terms: readonly string[];
}> = [
  {
    concept: 'anxiety',
    triggers: ['anxiety', 'anxious', 'panic', 'stress', 'stressed', 'overwhelmed'],
    terms: ['anxious', 'troubled', 'fret', 'worry', 'fear', 'distress', 'peace'],
  },
  {
    concept: 'burnout',
    triggers: ['burnout', 'exhausted', 'exhaustion', 'drained', 'fatigue'],
    terms: ['weary', 'heavy', 'burden', 'rest', 'stillness', 'refresh'],
  },
  {
    concept: 'mindfulness',
    triggers: ['mindfulness', 'mindful', 'meditation', 'meditate', 'presence'],
    terms: ['heedful', 'mindful', 'watchful', 'attentive', 'remembrance', 'meditate', 'stillness'],
  },
  {
    concept: 'nonviolence',
    triggers: ['nonviolence', 'pacifism', 'ahimsa', 'harmlessness'],
    terms: ['harmless', 'violence', 'non-violence', 'mercy', 'peace', 'strike', 'compassion'],
  },
  {
    concept: 'ego',
    triggers: ['ego', 'narcissism', 'narcissist', 'arrogance', 'arrogant', 'conceit'],
    terms: ['pride', 'proud', 'haughty', 'boast', 'arrogant', 'humble', 'humility'],
  },
  {
    concept: 'depression',
    triggers: ['depression', 'depressed', 'hopeless', 'hopelessness', 'despair'],
    terms: ['despair', 'downcast', 'brokenhearted', 'grief', 'sorrow', 'comfort', 'hope'],
  },
  {
    concept: 'altruism',
    triggers: ['altruism', 'altruistic', 'philanthropy', 'volunteering'],
    terms: ['charity', 'alms', 'generous', 'poor', 'needy', 'give', 'compassion'],
  },
  {
    concept: 'detachment',
    triggers: ['detachment', 'non-attachment', 'minimalism', 'materialism'],
    terms: ['attachment', 'clinging', 'desire', 'covet', 'greed', 'contentment', 'renounce'],
  },
  {
    concept: 'grief',
    triggers: ['grief', 'mourning', 'bereavement', 'heartbreak', 'loss'],
    terms: ['mourn', 'weep', 'sorrow', 'affliction', 'comfort', 'patience', 'grief'],
  },
  {
    concept: 'addiction',
    triggers: ['addiction', 'compulsion', 'craving', 'intoxication'],
    terms: ['craving', 'thirst', 'drunk', 'wine', 'intoxicant', 'restraint', 'self-control'],
  },
  {
    concept: 'gossip',
    triggers: ['gossip', 'slander', 'backbiting', 'rumor', 'rumour', 'defamation'],
    terms: ['backbite', 'slander', 'talebearer', 'tongue', 'whisper', 'false witness'],
  },
  {
    concept: 'envy',
    triggers: ['envy', 'jealousy', 'jealous', 'covetousness'],
    terms: ['envy', 'jealous', 'covet', 'begrudge', 'malice'],
  },
  {
    concept: 'debt',
    triggers: ['debt', 'loan', 'usury', 'mortgage', 'interest'],
    terms: ['usury', 'interest', 'debt', 'lend', 'borrow', 'pledge', 'creditor'],
  },
  {
    concept: 'ethics',
    triggers: ['ethics', 'morality', 'integrity', 'honesty', 'corruption'],
    terms: ['righteous', 'just', 'honest', 'truth', 'bribe', 'upright', 'virtue'],
  },
  {
    concept: 'gratitude',
    triggers: ['gratitude', 'grateful', 'thankfulness', 'appreciation'],
    terms: ['grateful', 'thank', 'thanksgiving', 'praise', 'bless'],
  },
  {
    concept: 'revenge',
    triggers: ['revenge', 'vengeance', 'retaliation', 'retribution', 'grudge'],
    terms: ['vengeance', 'retaliate', 'forgive', 'pardon', 'enemy', 'repay'],
  },
  {
    concept: 'ecology',
    triggers: ['ecology', 'environment', 'nature', 'sustainability', 'stewardship'],
    terms: ['earth', 'creation', 'trees', 'beasts', 'corrupt', 'steward', 'land'],
  },
  {
    concept: 'destiny',
    triggers: ['destiny', 'fate', 'predestination', 'karma', 'free will'],
    terms: ['decree', 'karma', 'action', 'reap', 'sow', 'choose', 'destiny'],
  },
];

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Match a query against the deterministic modern->classical concept table on
 * word boundaries (never bare substring matching, per AGENTS.md).
 */
export function bridgeModernConcept(query: string): ConceptBridgeMatch | null {
  const clean = query.trim().toLowerCase();
  if (!clean || clean.length < 3) return null;

  for (const entry of CONCEPT_MAP) {
    for (const trigger of entry.triggers) {
      const re = new RegExp(`\\b${escapeRegex(trigger)}\\b`, 'i');
      if (re.test(clean)) {
        return { concept: entry.concept, terms: entry.terms };
      }
    }
  }
  return null;
}
