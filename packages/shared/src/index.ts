import { z } from 'zod';

// ============================================================================
// Core Text Identifiers
// ============================================================================

/**
 * The corpora.
 *
 * Bukhari and Muslim are hadith, not scripture, and are named for their collections
 * rather than for a tradition. Both are ṣaḥīḥ by the consensus of Sunni scholarship,
 * which is why they are the only two: the four Sunan carry a per-hadith grade and
 * including them means shipping da'īf material with its grade attached, and al-Muwattaʾ
 * is more legal opinion than report.
 *
 * They are reported as two corpora rather than one "Hadith" corpus, because a
 * hadith is cited by its collection — al-Bukhari 2:4 is not the same claim as Muslim
 * 2:4 — and one bucket could not carry that distinction.
 */
export const TextIdSchema = z.enum([
  'quran',
  'talmud',
  'torah',
  'ot',
  'nt',
  'bukhari',
  'muslim',
  'enoch',
  'gita',
  'dhammapada',
  'tao',
]);
export type TextId = z.infer<typeof TextIdSchema>;

export { TEXT_IDS } from './constants';

export const LanguageSchema = z.enum([
  'arabic',
  'hebrew',
  'aramaic',
  'greek',
  'english',
  'sanskrit',
  'pali',
  'chinese',
]);

export const TraditionFamilySchema = z.enum(['abrahamic', 'dharmic_eastern']);
export type TraditionFamily = z.infer<typeof TraditionFamilySchema>;

export const TRADITION_FAMILIES: Record<TraditionFamily, { label: string; texts: readonly TextId[] }> = {
  abrahamic: {
    label: 'Abrahamic',
    texts: ['quran', 'torah', 'talmud', 'ot', 'nt', 'enoch', 'bukhari', 'muslim'],
  },
  dharmic_eastern: {
    label: 'Dharmic & Eastern',
    texts: ['gita', 'dhammapada', 'tao'],
  },
};

/**
 * Where a number came from. Reported everywhere a score is, so a reader is never
 * left assuming a model produced something a rule did.
 *
 *   jev      a hosted judgment model (TypeSafe)
 *   laya     Laya open-source System 1 decision model (ONNX / sidecar)
 *   local    a cross-encoder model running on this machine
 *   derived  a deterministic local rule — lexical overlap, theme intersection
 */
export const ScoreSourceSchema = z.enum(['jev', 'laya', 'local', 'derived']);
export type ScoreSource = z.infer<typeof ScoreSourceSchema>;

/** The concrete judge/derivation method a response was produced by. */
export const JudgeMethodSchema = z.enum([
  'jev_choice_noul',
  'laya_choice_noul',
  'derived_lexical_overlap',
]);
export type JudgeMethod = z.infer<typeof JudgeMethodSchema>;

/** Map a public source to its method; `local` is surfaced as derived. */
export function judgeMethodForSource(source: ScoreSource): JudgeMethod {
  if (source === 'jev') return 'jev_choice_noul';
  if (source === 'laya') return 'laya_choice_noul';
  return 'derived_lexical_overlap';
}

export type Language = z.infer<typeof LanguageSchema>;

// ============================================================================
// Passage & Text Models
// ============================================================================

export const PassageMetadataSchema = z.object({
  language: LanguageSchema,
  writingSystem: z.string(),
  canonicalOrder: z.number().int().nonnegative(),
  verseOrder: z.number().int().nonnegative().default(0),
  revelationOrder: z.number().int().positive().optional(),
  madhhab: z.string().optional(),
  juz: z.number().int().min(1).max(30).optional(),
  hizb: z.number().int().min(1).max(60).optional(),
  page: z.number().int().positive().optional(),
});
export type PassageMetadata = z.infer<typeof PassageMetadataSchema>;

export const TranslationSchema = z.object({
  id: z.string(),
  language: LanguageSchema,
  translator: z.string(),
  year: z.number().int().optional(),
  text: z.string(),
  isPrimary: z.boolean().default(false),
});
export type Translation = z.infer<typeof TranslationSchema>;

export const ThemeScoreSchema = z.object({
  theme: z.string(),
  score: z.number().min(0).max(1),
  confidence: z.number().min(0).max(1),
  evidence: z.array(z.string()),
  // 'manual' is a curator's own assignment and predates the local engine.
  source: z.union([ScoreSourceSchema, z.literal('manual')]).default('jev'),
});
export type ThemeScore = z.infer<typeof ThemeScoreSchema>;

/**
 * One theme, one column per tradition.
 *
 * Retrieval, not summary: the passages each corpus holds on the theme, with their
 * references. A comparison is the texts beside each other; anything written about
 * what they mean would be commentary, which this product does not write.
 *
 * `absent` is the field that matters most. A corpus with nothing above the bar is
 * reported as unlabelled, never as silent — the first is a fact about a classifier
 * and the second is a claim about a tradition, and only the first is supported.
 */
export const ThemeComparisonColumnSchema = z.object({
  textId: TextIdSchema,
  name: z.string(),
  direction: z.enum(['rtl', 'ltr']),
  total: z.number().int().nonnegative(),
  passages: z.array(z.object({
    passageKey: z.string(),
    book: z.string(),
    chapter: z.number().int(),
    verse: z.number().int(),
    text: z.string(),
    originalText: z.string(),
    language: z.string(),
    /** This passage's score for the theme, which is the column's own evidence. */
    score: z.number().min(0).max(1),
    /** Whether a model judged it or the local classifier did. */
    source: z.string(),
  })),
});
export type ThemeComparisonColumn = z.infer<typeof ThemeComparisonColumnSchema>;

export const ThemeComparisonSchema = z.object({
  theme: z.string(),
  label: z.string(),
  /** The bar used, returned so the page can state it rather than imply a fixed one. */
  bar: z.number().min(0).max(1),
  total: z.number().int().nonnegative(),
  columns: z.array(ThemeComparisonColumnSchema),
  absent: z.array(z.object({ textId: TextIdSchema, name: z.string() })),
  corporaSearched: z.number().int().nonnegative(),
  /** The distinct scores the bar admits. See the note on the schema. */
  scoreLevels: z.array(z.number()),
});
export type ThemeComparison = z.infer<typeof ThemeComparisonSchema>;

/**
 * A figure named across traditions.
 *
 * `unit` is load-bearing. The Quran corpus holds one passage per surah and the New
 * Testament one per verse, so the mention counts are not measuring the same thing
 * and printing them side by side without the unit would invent a comparison.
 *
 * `absent` carries a reason for every corpus deliberately left out, because a gap in
 * a page about one person is the easiest place in the product to imply a silence
 * that is really a coverage gap or a name collision.
 */
export const FigureCorpusSchema = z.object({
  textId: TextIdSchema,
  name: z.string(),
  direction: z.enum(['rtl', 'ltr']),
  /** 'surah' or 'verse' — how this corpus is divided. */
  unit: z.string(),
  mentions: z.number().int().nonnegative(),
  /** The surface forms this corpus uses for the figure. */
  forms: z.array(z.string()),
  /** 'attesting' or 'polemical'. */
  stance: z.string(),
  sample: z.array(z.object({
    passageKey: z.string(),
    book: z.string(),
    chapter: z.number().int(),
    verse: z.number().int(),
    text: z.string(),
  })),
});
export type FigureCorpus = z.infer<typeof FigureCorpusSchema>;

export const FigureSchema = z.object({
  slug: z.string(),
  name: z.string(),
  basis: z.object({
    identification: z.string().optional(),
    passageKeys: z.array(z.string()).optional(),
    excluded: z
      .object({
        corpora: z.array(z.string()),
        reasons: z.record(z.string(), z.string()).optional(),
      })
      .optional(),
  }),
  corpora: z.array(FigureCorpusSchema),
  absent: z.array(z.object({ textId: z.string(), name: z.string(), reason: z.string() })),
  totalMentions: z.number().int().nonnegative(),
});
export type Figure = z.infer<typeof FigureSchema>;

export const FigureSummarySchema = z.object({
  slug: z.string(),
  name: z.string(),
  totalMentions: z.number().int().nonnegative(),
  forms: z.array(z.string()),
  corpora: z.array(
    z.object({
      textId: TextIdSchema,
      name: z.string(),
      unit: z.string(),
      mentions: z.number().int().nonnegative(),
    })
  ),
});
export type FigureSummary = z.infer<typeof FigureSummarySchema>;

export const CrossRefTypeSchema = z.enum([
  'quote',
  'allusion',
  'thematic',
  'linguistic',
  'narrative',
  'theological',
]);
export type CrossRefType = z.infer<typeof CrossRefTypeSchema>;

export const CrossRefSchema = z.object({
  targetPassageId: z.string(),
  targetText: TextIdSchema,
  type: CrossRefTypeSchema,
  strength: z.number().min(0).max(1),
  direction: z.enum(['bidirectional', 'source_to_target', 'target_to_source']),
  notes: z.string(),
  detectedBy: z.enum(['jev', 'manual', 'derived']).default('jev'),
});
export type CrossRef = z.infer<typeof CrossRefSchema>;

// ============================================================================
// Historical Context
// ============================================================================

/**
 * A dated claim about a text, with the basis for it.
 *
 * Years are signed integers: negative is BCE, positive is CE. There is no year
 * zero, so a range crossing the era boundary is written -1 to 1 and shown as
 * "1 BCE – 1 CE". Always a range, never a point: these texts were composed and
 * edited over centuries, and most datings are contested.
 */
/**
 * Whether a human has checked a dating claim, and who.
 *
 * Unreviewed is the default and is shown in the UI. The claims come from
 * general reference ranges, and the product does not present them as settled
 * until someone qualified has signed off on the range, the basis and the
 * source. A reviewed claim without a reviewer or a date is invalid, so the
 * label cannot be set by accident.
 */
export const HistoricalReviewSchema = z
  .object({
    status: z.enum(['unreviewed', 'reviewed']),
    reviewer: z.string().min(1).optional(),
    reviewedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'expected YYYY-MM-DD').optional(),
  })
  .refine((review) => review.status !== 'reviewed' || (Boolean(review.reviewer) && Boolean(review.reviewedAt)), {
    message: 'a reviewed claim needs a reviewer and a reviewedAt date',
  });
export type HistoricalReview = z.infer<typeof HistoricalReviewSchema>;

export const HistoricalClaimSchema = z
  .object({
    kind: z.enum(['composition', 'manuscript']),
    startYear: z.number().int(),
    endYear: z.number().int(),
    basis: z.enum(['scholarly_consensus', 'traditional', 'disputed', 'extant_witness']),
    label: z.string().min(1),
    /** Required: a dating with no source is not displayed. */
    source: z.string().min(1),
    sourceUrl: z.string().url().optional(),
    review: HistoricalReviewSchema.default({ status: 'unreviewed' }),
  })
  .refine((claim) => claim.startYear <= claim.endYear, {
    message: 'startYear must not be later than endYear',
  });
export type HistoricalClaim = z.infer<typeof HistoricalClaimSchema>;

export const HistoricalOriginSchema = z.object({
  place: z.string().min(1),
  source: z.string().min(1),
  sourceUrl: z.string().url().optional(),
});

/**
 * Dating and origin for one corpus or one book.
 *
 * Keyed by textId, with an optional bookId for a book-specific entry. The API
 * merges a book entry with its corpus entry: book claims first, then corpus
 * claims, and a book origin wins over the corpus origin. That lets a corpus
 * state its manuscripts once while each book states its own composition.
 */
export const HistoricalContextSchema = z.object({
  textId: TextIdSchema,
  bookId: z.string().optional(),
  claims: z.array(HistoricalClaimSchema).default([]),
  origin: HistoricalOriginSchema.optional(),
});
export type HistoricalContext = z.infer<typeof HistoricalContextSchema>;

export const PassageSchema = z.object({
  id: z.string(),
  passageKey: z.string(), // canonical key: "quran:2:1:255", "nt:john:3:16"
  textId: TextIdSchema,
  book: z.string(),
  chapter: z.number().int().positive(),
  verse: z.number().int().positive(),
  originalText: z.string(),
  translation: z.string(), // Primary English translation
  /**
   * Name of the primary translation, so a switcher can say what you are reading
   * without the reader having to infer it from the text.
   */
  primaryTranslationName: z.string().optional(),
  /**
   * Translations other than the primary.
   *
   * The primary is excluded deliberately: it is already in `translation`, and
   * listing it here too made the UI offer "1 other translation" whose text was
   * identical to the one on screen.
   */
  alternativeTranslations: z.array(TranslationSchema).default([]),
  metadata: PassageMetadataSchema,
  /**
   * Dating and origin for this passage's book, when recorded. Structured and
   * sourced; absent rather than guessed when nothing is known.
   *
   * Populated on single-passage reads only. It is book-level data, so list and
   * chapter responses omit it rather than repeat it once per verse.
   */
  historical: HistoricalContextSchema.optional(),
  embeddings: z.array(z.number()).default([]), // Semantic vector
  themes: z.array(ThemeScoreSchema).default([]),
  crossReferences: z.array(CrossRefSchema).default([]),
});
export type Passage = z.infer<typeof PassageSchema>;

// ============================================================================
// Search & Query Models
// ============================================================================

export const SearchIntentSchema = z.enum([
  'comparison',
  'explanation',
  'thematic_study',
  'linguistic_analysis',
  'cross_reference',
  'reading',
  'unknown',
]);
export type SearchIntent = z.infer<typeof SearchIntentSchema>;

export const SearchFiltersSchema = z.object({
  texts: z.array(TextIdSchema).optional(),
  books: z.array(z.string()).optional(),
  chapters: z.array(z.number().int().positive()).optional(),
  languages: z.array(LanguageSchema).optional(),
  themes: z.array(z.string()).optional(),
});
export type SearchFilters = z.infer<typeof SearchFiltersSchema>;

export const SearchQuerySchema = z.object({
  query: z.string().min(1),
  intent: SearchIntentSchema.optional(),
  filters: SearchFiltersSchema.optional(),
  limit: z.number().int().positive().max(100).default(20),
  offset: z.number().int().nonnegative().default(0),
  includeScores: z.boolean().default(true),
  /**
   * Re-rank the full-text shortlist with Jev so results are ranked by meaning,
   * not only by shared words. Costs one extra request per search.
   */
  semantic: z.boolean().default(true),
  /** Widen a literal query with the vocabulary of the theme it names. */
  expand: z.boolean().default(true),
  /** Internal: use only deterministic static concept widening, no Jev expansion. */
  conceptualOnly: z.boolean().optional(),
});
export type SearchQuery = z.infer<typeof SearchQuerySchema>;

export const SearchResultSchema = z.object({
  passage: PassageSchema,
  score: z.number().min(0).max(1),
  matchedFields: z.array(z.string()),
  highlights: z.record(z.string(), z.array(z.string())),
  intentConfidence: z.number().min(0).max(1).optional(),
  /** Full-text relevance before any Jev re-ranking, 0-1. */
  textScore: z.number().min(0).max(1).optional(),
  /** Jev's relevance for this result, 0-1. Absent when Jev did not run. */
  semanticScore: z.number().min(0).max(1).optional(),
  /**
   * Present when this passage was not found by the words the reader typed.
   *
   * A search result that does not contain the query is not a search result, and
   * the difference is invisible unless the result says so. `term` is the word that
   * actually reached this passage: a theme keyword for an English widening, a
   * curated conceptual/transliteration variant, or an original-language term
   * drawn from the cross-lingual map. Absent on a literal
   * match, which is the case that needs no explanation.
   */
  widenedVia: z
    .object({
      kind: z.enum(['theme', 'xlingual', 'concept']),
      term: z.string(),
      language: z.string().optional(),
    })
    .optional(),
});
export type SearchResult = z.infer<typeof SearchResultSchema>;

/** What the corpus as a whole has to say about a query. */
export const CorpusVerdictSchema = z.enum(['addressed', 'partial', 'unaddressed', 'unknown']);
export type CorpusVerdict = z.infer<typeof CorpusVerdictSchema>;

/**
 * Which retrieval pass produced the results. See the relaxed pass in
 * apps/api/src/search/postgres.ts.
 */
export const MatchModeSchema = z.enum(['exact', 'relaxed', 'filters-only']);
export type MatchMode = z.infer<typeof MatchModeSchema>;

export const SearchResponseSchema = z.object({
  results: z.array(SearchResultSchema),
  total: z.number().int().nonnegative(),
  query: SearchQuerySchema,
  tookMs: z.number().int().nonnegative(),
  suggestions: z.array(z.string()).default([]),
  intent: SearchIntentSchema.default('unknown'),
  intentSource: ScoreSourceSchema.default('derived'),
  /**
   * The terms a query was widened with, so the page can say so once rather than
   * per row. Empty when the query was taken literally.
   */
  widenedTerms: z
    .array(
      z.object({
        kind: z.enum(['theme', 'xlingual', 'concept']),
        term: z.string(),
        language: z.string().optional(),
        /** Passages this term matches at all. */
        hits: z.number().int().nonnegative(),
        /**
         * Passages it reaches that the reader's own words did not.
         *
         * `hits - novel` is what the English widening had already found through the
         * translation, which is most of it: the corpus is translated, so a passage
         * about wisdom usually contains the English word as well. `novel` is the
         * part that exists only because of this term, and it is the number worth
         * showing.
         */
        novel: z.number().int().nonnegative(),
      })
    )
    .default([]),
  /**
   * 'unaddressed' means these texts say nothing on the topic. That is a real
   * answer, and a more useful one than the least-bad keyword matches.
   */
  verdict: CorpusVerdictSchema.default('unknown'),
  rerankSource: ScoreSourceSchema.default('derived'),
  /** Theme the query was widened with, when one was recognised. */
  expandedTheme: z.string().nullable().default(null),
  /**
   * How the results were matched.
   *
   * 'relaxed' means full-text found nothing and the search fell back to trigram
   * similarity, so these passages resemble the term rather than contain it. The
   * UI shows that, because a result the reader did not type is a different kind
   * of claim than one they did.
   */
  matchMode: MatchModeSchema.default('exact'),
});
export type SearchResponse = z.infer<typeof SearchResponseSchema>;

// ============================================================================
// Topics
// ============================================================================

/**
 * A narrower question inside a topic, run as a real search.
 *
 * `themes` is empty for every curated facet. It exists because scoping is
 * sometimes right, but a keyword classifier and a phrase query intersect to
 * almost nothing — see the note in the API's topics service.
 */
export const TopicFacetSchema = z.object({
  id: z.string(),
  query: z.string(),
  themes: z.array(z.string()).default([]),
});

/**
 * A curated entry point.
 *
 * `passages`, `books` and `corpora` are measured from the corpus, not declared.
 * A topic below the coverage floor is not served at all, so a quick link is never
 * a dead end.
 */
export const TopicSchema = z.object({
  slug: z.string(),
  theme: z.string(),
  facets: z.array(TopicFacetSchema),
  passages: z.number().int().nonnegative(),
  books: z.number().int().nonnegative(),
  corpora: z.array(TextIdSchema),
});
export type Topic = z.infer<typeof TopicSchema>;
export type TopicFacet = z.infer<typeof TopicFacetSchema>;

// ============================================================================
// Library
// ============================================================================

/**
 * A saved passage, hydrated.
 *
 * `passage` is null when the passage has left the corpus since it was saved. The
 * entry is still returned, because a list that silently shortens is
 * indistinguishable from data loss and the reader is the only one who can tell.
 */
export const LibraryEntrySchema = z.object({
  passageKey: z.string(),
  savedAt: z.string(),
  collectionId: z.string().nullable().default(null),
  passage: PassageSchema.nullable().default(null),
});
export type LibraryEntry = z.infer<typeof LibraryEntrySchema>;

// ============================================================================
// Related Passages
// ============================================================================

/**
 * One passage that relates to another, with the kind of relation stated.
 *
 * The three kinds are not comparable and the type says so. `verbatim` is
 * arithmetic over the stored texts — a run of identical words, checkable by
 * looking. `relation` is a model's judgement. `theme` is a keyword classifier's
 * tag, and every theme in the app is currently that. Ranking them in one column
 * without the label would let the first lend its authority to the third.
 */

/* ============================================================================
   Journeys — a reader's own path through the corpora
   ============================================================================ */

/** Which detected relation an edge on the graph came from. */
export const JourneyEdgeKindSchema = z.enum([
  'quotation',
  'allusion',
  'alignment',
  'shared-theme',
]);
export type JourneyEdgeKind = z.infer<typeof JourneyEdgeKindSchema>;

export const JourneyNodeSchema = z.object({
  id: z.string(),
  passageKey: z.string(),
  position: z.number().int(),
  note: z.string().nullable(),
  /** Null when the passage has since left the corpus; the node is kept anyway. */
  missing: z.boolean().default(false),
});
export type JourneyNode = z.infer<typeof JourneyNodeSchema>;

/**
 * An edge, and the relation it was read from.
 *
 * `from`/`to` are passage keys and `provenance` is who detected the relation.
 * They cannot share a name: an edge has two endpoints and one detector, and
 * collapsing them is how a graph ends up showing a reader's own assertion in
 * the same style as a quotation somebody found in the text.
 */
export const JourneyEdgeSchema = z.object({
  from: z.string(),
  to: z.string(),
  kind: JourneyEdgeKindSchema,
  /** 0–1, taken from the underlying relation. */
  strength: z.number().min(0).max(1),
  /**
   * Read from the stored relation rather than asserted here, because this app's
   * whole claim is that a reader can tell a claim from a quote. `derived` is
   * local scoring, `jev` the judge, `manual` a human.
   */
  provenance: z.enum(['jev', 'derived', 'manual']),
  /** Which theme, when kind is shared-theme. */
  theme: z.string().optional(),
});
export type JourneyEdge = z.infer<typeof JourneyEdgeSchema>;

export const JourneySummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  nodeCount: z.number().int(),
  corpora: z.array(TextIdSchema),
  /** Ordered passage keys currently in this journey, for instant membership checks in the UI. */
  nodeKeys: z.array(z.string()).default([]),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type JourneySummary = z.infer<typeof JourneySummarySchema>;

/** One node of the graph with the passage it points at. */
export const JourneyGraphNodeSchema = z.object({
  passageKey: z.string(),
  textId: TextIdSchema,
  book: z.string(),
  chapter: z.number().int(),
  verse: z.number().int(),
  position: z.number().int(),
  note: z.string().nullable(),
  preview: z.string(),
  originalText: z.string(),
  language: z.string(),
  missing: z.boolean(),
});
export type JourneyGraphNode = z.infer<typeof JourneyGraphNodeSchema>;

/**
 * A relation between two of the reader's own passages that they have not drawn.
 *
 * Offered rather than drawn. A graph built only from what is already in it is as
 * sparse as the reader's first few choices, and drawing a diagram of six nodes
 * with four edges tells them nothing about what they have not chosen. Naming the
 * missing links is the useful half.
 */
export const JourneySuggestionSchema = z.object({
  from: z.string(),
  to: z.string(),
  kind: JourneyEdgeKindSchema,
  strength: z.number().min(0).max(1),
  provenance: z.enum(['jev', 'derived', 'manual']),
  theme: z.string().optional(),
  /** The quoted words, for a quotation or an allusion. */
  sharedText: z.string().optional(),
  /** Short English preview of the suggested target passage so readers can decide before adding. */
  preview: z.string().optional(),
  /** Corpus of the suggested target passage. */
  targetTextId: TextIdSchema.optional(),
});
export type JourneySuggestion = z.infer<typeof JourneySuggestionSchema>;

export const JourneyGraphSchema = z.object({
  journey: JourneySummarySchema,
  nodes: z.array(JourneyGraphNodeSchema),
  edges: z.array(JourneyEdgeSchema),
  /**
   * Pairs the reader can reach but has not included. The graph is otherwise
   * only as connected as their taste in the first few verses, and saying so is
   * more useful than drawing a sparse diagram.
   */
  suggested: z.array(JourneySuggestionSchema).default([]),
});
export type JourneyGraph = z.infer<typeof JourneyGraphSchema>;

/** Nothing in the journey surface is unbounded; these are the service's own limits. */
export const JOURNEY_LIMITS = {
  maxJourneys: 40,
  maxNodes: 200,
  nameLength: 80,
  noteLength: 2000,
} as const;

/**
 * Reward and cap constants for journey acts.
 *
 * These live in the shared contract so the API and the UI quote the same numbers
 * without either side quietly recomputing them. XP is awarded by the server from
 * the event ledger; the UI only displays the result.
 */
export const JOURNEY_GAMIFICATION_LIMITS = {
  xp: {
    stop: 10,
    discoveryCheck: 15,
    takeawayNote: 20,
    completeJourney: 50,
  },
  dailyCapXp: {
    stop: 150,
    discoveryCheck: 150,
    takeawayNote: 100,
    completeJourney: 100,
  },
  maxIdempotencyKeyLength: 200,
  maxAnswerLength: 200,
} as const;

export const JourneyEventKindSchema = z.enum([
  'stop',
  'check',
  'takeaway',
  'journey_complete',
]);
export type JourneyEventKind = z.infer<typeof JourneyEventKindSchema>;

export const DiscoveryCheckOptionSchema = z.object({
  id: z.string().min(1).max(200),
  value: z.string().min(1).max(200),
});
export type DiscoveryCheckOption = z.infer<typeof DiscoveryCheckOptionSchema>;

/**
 * A discovery check as the client sees it. The correct answer is deliberately
 * absent: the client submits an option value, and the server compares it with the
 * corpus relation. This is the difference between a quiz and a lookup with a
 * hidden key.
 */
export const DiscoveryCheckSchema = z.object({
  kind: z.enum(['tradition_link', 'relation_kind', 'corpus_source']),
  passageKey: z.string(),
  targetPassageKey: z.string().optional(),
  targetTextId: TextIdSchema.optional(),
  edgeKind: z.string().optional(),
  provenance: z.enum(['jev', 'derived', 'manual']).optional(),
  theme: z.string().optional(),
  options: z.array(DiscoveryCheckOptionSchema).min(2),
});
export type DiscoveryCheck = z.infer<typeof DiscoveryCheckSchema>;

/**
 * The public shape served by GET /api/journeys/:id/checks/:passageKey. It omits
 * the answer fields that remain on the internal check used by submit.
 */
export type PublicDiscoveryCheck = Omit<DiscoveryCheck, 'targetTextId' | 'edgeKind'>;

export const JourneyProgressSchema = z.object({
  journeyId: z.string(),
  totalStops: z.number().int().nonnegative(),
  stops: z.number().int().nonnegative(),
  checks: z.number().int().nonnegative(),
  takeaways: z.number().int().nonnegative(),
  completedJourneys: z.number().int().nonnegative(),
  xp: z.number().int().nonnegative(),
  daysVisited: z.number().int().nonnegative(),
  daysVisitedThisWeek: z.number().int().nonnegative(),
  activeDays: z.array(z.string()).max(3650),
  checkedPassages: z.array(z.string()).max(1000),
  completedPassages: z.array(z.string()).max(1000),
  badges: z.array(z.string()).max(100),
  caps: z.object({
    stop: z.object({ cap: z.number().int(), awarded: z.number().int() }),
    discoveryCheck: z.object({ cap: z.number().int(), awarded: z.number().int() }),
    takeawayNote: z.object({ cap: z.number().int(), awarded: z.number().int() }),
    completeJourney: z.object({ cap: z.number().int(), awarded: z.number().int() }),
  }),
});
export type JourneyProgress = z.infer<typeof JourneyProgressSchema>;

export const RelatedPassageSchema = z.object({
  passageKey: z.string(),
  textId: TextIdSchema,
  book: z.string(),
  chapter: z.number().int(),
  verse: z.number().int(),
  preview: z.string(),
  originalText: z.string(),
  language: z.string(),
  kind: z.enum(['verbatim', 'relation', 'theme']),
  relation: z.string(),
  strength: z.number(),
  source: z.string(),
  sharedText: z.string().optional(),
  sharedTheme: z.string().optional(),
});
export type RelatedPassage = z.infer<typeof RelatedPassageSchema>;

export const RelatedPassagesSchema = z.object({
  passageKey: z.string(),
  empty: z.boolean(),
  byKind: z.object({
    verbatim: z.array(RelatedPassageSchema),
    relation: z.array(RelatedPassageSchema),
    theme: z.array(RelatedPassageSchema),
  }),
});
export type RelatedPassages = z.infer<typeof RelatedPassagesSchema>;

// ============================================================================
// Citations
// ============================================================================

/**
 * One passage that shares verbatim words with the one being read.
 *
 * `sharedText` is the run itself and `otherText` is the other passage in full, so
 * a reader can check the claim against the text without leaving the page. Neither
 * field says which passage came first, because the stored data does not.
 */
export const CitationMemberSchema = z.object({
  passageId: z.string(),
  passageKey: z.string(),
  textId: TextIdSchema,
  book: z.string(),
  chapter: z.number().int(),
  verse: z.number().int(),
  ownText: z.string(),
  otherText: z.string(),
  sharedText: z.string(),
  sharedRuns: z.array(z.string()),
  longestRun: z.number().int(),
  words: z.number().int(),
  strength: z.number(),
  detectedBy: z.string(),
  notes: z.string(),
  selfIsTextA: z.boolean(),
});

export const CitationGroupSchema = z.object({
  textId: TextIdSchema,
  count: z.number().int(),
  members: z.array(CitationMemberSchema),
});

export const PassageCitationsSchema = z.object({
  passageKey: z.string(),
  textId: TextIdSchema,
  total: z.number().int(),
  groups: z.array(CitationGroupSchema),
});
export type PassageCitations = z.infer<typeof PassageCitationsSchema>;
export type CitationGroup = z.infer<typeof CitationGroupSchema>;
export type CitationMember = z.infer<typeof CitationMemberSchema>;

/** A typed reference that resolved to a real passage. */
export const ResolvedCitationSchema = z.object({
  passageId: z.string(),
  passageKey: z.string(),
  textId: TextIdSchema,
  book: z.string(),
  chapter: z.number().int(),
  verse: z.number().int(),
  translation: z.string(),
  originalText: z.string(),
});
export type ResolvedCitation = z.infer<typeof ResolvedCitationSchema>;

// ============================================================================
// Passage Journey
// ============================================================================

/**
 * One passage inside a journey group.
 *
 * `score` is this passage's own confidence on the group's theme, which is not the
 * score of the passage the reader started from — keeping them separate is what
 * stops a strong-looking number from being read as a claim about the source.
 */
export const JourneyMemberSchema = z.object({
  passageKey: z.string(),
  textId: TextIdSchema,
  book: z.string(),
  chapter: z.number().int(),
  verse: z.number().int(),
  preview: z.string(),
  score: z.number(),
  chronologicalOrder: z.number().int(),
  source: z.string(),
});

/**
 * A context, and the passages that share it.
 *
 * `crossText` is false when every member is from one corpus. That is not a failed
 * journey, but it is a weaker finding and the UI labels it as one.
 */
export const JourneyGroupSchema = z.object({
  theme: z.string(),
  category: z.string().nullable().default(null),
  sourceScore: z.number(),
  members: z.array(JourneyMemberSchema),
  corpora: z.array(TextIdSchema),
  books: z.array(z.string()),
  crossText: z.boolean(),
});

export const PassageJourneySchema = z.object({
  passageKey: z.string(),
  textId: TextIdSchema,
  book: z.string(),
  chapter: z.number().int(),
  verse: z.number().int(),
  groups: z.array(JourneyGroupSchema),
});
export type PassageJourney = z.infer<typeof PassageJourneySchema>;
export type JourneyMember = z.infer<typeof JourneyMemberSchema>;
export type JourneyGroup = z.infer<typeof JourneyGroupSchema>;

// ============================================================================
// Comparison Models
// ============================================================================

export const AlignmentTypeSchema = z.enum([
  'direct_quote',
  'strong_allusion',
  'thematic_parallel',
  'linguistic_cognate',
  'narrative_parallel',
  'theological_echo',
  'none',
]);
export type AlignmentType = z.infer<typeof AlignmentTypeSchema>;

export const AlignmentSchema = z.object({
  passageAId: z.string(),
  passageBId: z.string(),
  type: AlignmentTypeSchema,
  strength: z.number().min(0).max(1),
  matchedSegments: z.array(
    z.object({
      textA: z.string(),
      textB: z.string(),
      startA: z.number(),
      endA: z.number(),
      startB: z.number(),
      endB: z.number(),
    })
  ),
  notes: z.string(),
  // Which judge produced the type and the strength. Without this the UI would have
  // to assert that every score came from Jev, which is false whenever the local
  // fallback ran.
  source: ScoreSourceSchema.default('derived'),
});
export type Alignment = z.infer<typeof AlignmentSchema>;

/**
 * How many passages one comparison may hold. Eight is one column per corpus in
 * TEXT_IDS plus three, which is the point at which the panel grid stops being
 * readable side by side. The cap bounds the request: alignments are all pairs, so
 * it is what keeps one comparison to a single batched Jev call of a sane size.
 */
export const MAX_COMPARISON_PASSAGES = 8;

export const ComparisonRequestSchema = z.object({
  passageIds: z.array(z.string()).min(2).max(MAX_COMPARISON_PASSAGES),
  options: z.object({
    includeAlignments: z.boolean().default(true),
    includeThemes: z.boolean().default(true),
    includeCrossRefs: z.boolean().default(true),
    syncScrolling: z.boolean().default(true),
  }).default({ includeAlignments: true, includeThemes: true, includeCrossRefs: true, syncScrolling: true }),
});
export type ComparisonRequest = z.infer<typeof ComparisonRequestSchema>;

export const ComparisonResponseSchema = z.object({
  passages: z.array(PassageSchema),
  alignments: z.array(AlignmentSchema),
  sharedThemes: z.array(
    z.object({
      theme: z.string(),
      passages: z.record(z.string(), z.array(z.string())), // passageId -> evidence[]
      avgScore: z.number().min(0).max(1),
    })
  ),
  crossReferences: z.array(
    z.object({
      sourcePassageId: z.string(),
      targetPassageId: z.string(),
      type: z.string(),
      strength: z.number().min(0).max(1),
      notes: z.string(),
    })
  ).default([]),
  metadata: z.object({
    textCount: z.number(),
    totalVerses: z.number(),
    // Total pairs the passages form. Equal to alignments.length only when every
    // pair cleared the interest threshold, so the UI can say what was dropped.
    totalPairs: z.number(),
    // Whether a model is reachable at all. The UI must not claim links were
    // scored locally "because no key is configured" when the truth is that they
    // came from a previous run's cache.
    jevConfigured: z.boolean(),
    // Pairs answered from the alignments table rather than by asking the model.
    cachedPairs: z.number(),
    generatedAt: z.date(),
  }),
});
export type ComparisonResponse = z.infer<typeof ComparisonResponseSchema>;

// ============================================================================
// Recommendation Models
// ============================================================================

export const RecommendationWeightsSchema = z
  .object({
    thematic: z.number().min(0).max(1),
    linguistic: z.number().min(0).max(1),
    historical: z.number().min(0).max(1),
    narrative: z.number().min(0).max(1),
    theological: z.number().min(0).max(1),
  })
  .refine(
    (w) => Math.abs(w.thematic + w.linguistic + w.historical + w.narrative + w.theological - 1) < 0.01,
    { message: 'Weights must sum to 1.0' }
  );
export type RecommendationWeights = z.infer<typeof RecommendationWeightsSchema>;

/** Weights as they arrive from a client: partial, and normalised downstream. */
export const RecommendationWeightsInputSchema = z.object({
  thematic: z.number().min(0).max(1).optional(),
  linguistic: z.number().min(0).max(1).optional(),
  historical: z.number().min(0).max(1).optional(),
  narrative: z.number().min(0).max(1).optional(),
  theological: z.number().min(0).max(1).optional(),
});
export type RecommendationWeightsInput = z.infer<typeof RecommendationWeightsInputSchema>;


export const ScoreBreakdownSchema = z.object({
  thematic: z.number().min(0).max(1),
  linguistic: z.number().min(0).max(1),
  historical: z.number().min(0).max(1),
  narrative: z.number().min(0).max(1),
  theological: z.number().min(0).max(1),
  composite: z.number().min(0).max(1),
});
export type ScoreBreakdown = z.infer<typeof ScoreBreakdownSchema>;

export const RecommendationSchema = z.object({
  passageId: z.string(),
  passageKey: z.string(),
  textId: TextIdSchema,
  book: z.string(),
  chapter: z.number().int().positive(),
  verse: z.number().int().positive(),
  preview: z.string().max(200),
  scores: ScoreBreakdownSchema,
  reasoning: z.string(), // Human-readable breakdown
  matchedThemes: z.array(z.string()),
  matchedTerms: z.array(z.string()),
  // Whether a model judged this pair or a local rule did. Without it the UI would
  // have to present every number as model output, which is false when Jev is absent
  // or when the pair fell back.
  source: ScoreSourceSchema.default('derived'),
  // True when these scores came from a previous judgement rather than this request.
  cached: z.boolean().default(false),
});
export type Recommendation = z.infer<typeof RecommendationSchema>;

export const RecommendationRequestSchema = z.object({
  passageId: z.string(),
  passageKey: z.string().optional(),
  locale: z.string().min(2).max(16).optional(),
  weights: RecommendationWeightsSchema.optional(),
  limit: z.number().int().positive().max(20).default(10),
  excludeTexts: z.array(TextIdSchema).optional(),
  excludeSameBook: z.boolean().default(false),
  minScore: z.number().min(0).max(1).default(0.3),
});
export type RecommendationRequest = z.infer<typeof RecommendationRequestSchema>;

export const RecommendationResponseSchema = z.object({
  recommendations: z.array(RecommendationSchema),
  sourcePassage: PassageSchema,
  weights: RecommendationWeightsSchema,
  /** Whether any recommendation in this list was model-judged. */
  source: ScoreSourceSchema.default('derived'),
  /** How many of these were recombined from the affinity cache. */
  cachedCount: z.number().int().min(0).default(0),
  generatedAt: z.date(),
});
export type RecommendationResponse = z.infer<typeof RecommendationResponseSchema>;

// ============================================================================
// Thematic Exploration Models
// ============================================================================

export const ThemeMapNodeSchema = z.object({
  theme: z.string(),
  passages: z.array(z.string()), // passageIds
  score: z.number().min(0).max(1),
  relatedThemes: z.array(z.string()),
  texts: z.array(TextIdSchema),
});
export type ThemeMapNode = z.infer<typeof ThemeMapNodeSchema>;

export const ThemeJourneyStepSchema = z.object({
  theme: z.string(),
  passageId: z.string(),
  textId: TextIdSchema,
  book: z.string(),
  chapter: z.number(),
  verse: z.number(),
  preview: z.string(),
  chronologicalOrder: z.number(),
  score: z.number().min(0).max(1),
  /**
   * Where this passage's score on this theme came from: 'jev' or 'derived' for
   * the local classifier, 'manual' where a person set it.
   *
   * On the step rather than only on the response, because one journey mixes
   * scores from different sources and a single label for the whole page would
   * misdescribe most of the rows on it.
   */
  source: z.string().default('derived'),
});
export type ThemeJourneyStep = z.infer<typeof ThemeJourneyStepSchema>;

// ============================================================================
// Book/Structure Metadata
// ============================================================================

export const BookMetadataSchema = z.object({
  textId: TextIdSchema,
  id: z.string(), // e.g., "quran:2", "nt:john"
  name: z.string(),
  nameOriginal: z.string().optional(),
  nameTransliterated: z.string().optional(),
  chapterCount: z.number().int().positive(),
  verseCount: z.number().int().positive(),
  order: z.number().int().positive(),
  testament: z.enum(['old', 'new', 'quran', 'talmud', 'torah']).optional(),
  category: z.string().optional(), // e.g., "pentateuch", "gospel", "pauline"
  description: z.string().optional(),
});
export type BookMetadata = z.infer<typeof BookMetadataSchema>;

// ============================================================================
// API Response Wrappers
// ============================================================================

export const ApiSuccessSchema = <T extends z.ZodTypeAny>(dataSchema: T) =>
  z.object({
    success: z.literal(true),
    data: dataSchema,
    meta: z.object({
      timestamp: z.date(),
      version: z.string(),
      requestId: z.string().optional(),
    }).optional(),
  });

export const ApiErrorSchema = z.object({
  success: z.literal(false),
  error: z.object({
    code: z.string(),
    message: z.string(),
    details: z.record(z.string(), z.unknown()).optional(),
  }),
  meta: z.object({
    timestamp: z.date(),
    requestId: z.string().optional(),
  }).optional(),
});

export type ApiSuccess<T> = z.infer<ReturnType<typeof ApiSuccessSchema<z.ZodTypeAny>>> & { data: T };
export type ApiError = z.infer<typeof ApiErrorSchema>;

// ============================================================================
// Utility Types
// ============================================================================

export type PassageKey = `${TextId}:${string}:${number}:${number}`;

export const PassageKeySchema = z
  .string()
  .regex(
    /^(quran|talmud|torah|ot|nt|bukhari|muslim|enoch|gita|dhammapada|tao):[^:]+:\d+:\d+$/,
    'Passage keys look like textId:book:chapter:verse, e.g. quran:2:1:255 or nt:john:3:16'
  );

export function createPassageKey(textId: TextId, book: string, chapter: number, verse: number): PassageKey {
  return `${textId}:${book}:${chapter}:${verse}`;
}

export function parsePassageKey(key: PassageKey): { textId: TextId; book: string; chapter: number; verse: number } {
  const [textId, book, chapter, verse] = key.split(':');
  return {
    textId: textId as TextId,
    book,
    chapter: parseInt(chapter, 10),
    verse: parseInt(verse, 10),
  };
}

// ============================================================================
// Constants
// ============================================================================

export const TEXT_METADATA: Record<TextId, {
  name: string;
  originalLanguage: Language;
  englishTranslations: string[];
  bookCount: number;
  totalVerses: number;
  direction: 'rtl' | 'ltr';
}> = {
  quran: {
    name: 'Quran',
    originalLanguage: 'arabic',
    englishTranslations: ['Sahih International', 'Pickthall', 'Yusuf Ali', 'Muhsin Khan', 'Arberry'],
    bookCount: 114,
    totalVerses: 6236,
    direction: 'rtl',
  },
  talmud: {
    name: 'Talmud (Babylonian)',
    originalLanguage: 'aramaic',
    englishTranslations: ['Soncino', 'Steinsaltz', 'Artscroll', 'Koren'],
    bookCount: 63, // tractates
    totalVerses: 0, // Not verse-based
    direction: 'rtl',
  },
  torah: {
    name: 'Torah (Pentateuch)',
    originalLanguage: 'hebrew',
    englishTranslations: ['JPS 1917', 'JPS 1985', 'Artscroll', 'Fox', 'Alter'],
    bookCount: 5,
    totalVerses: 5845,
    direction: 'rtl',
  },
  ot: {
    name: 'Old Testament',
    originalLanguage: 'hebrew',
    englishTranslations: ['KJV', 'ESV', 'NRSV', 'NIV', 'JPS', 'NKJV'],
    bookCount: 39, // Protestant canon
    totalVerses: 23145,
    direction: 'ltr',
  },
  bukhari: {
    name: 'Sahih al-Bukhari',
    originalLanguage: 'arabic',
    englishTranslations: ['Sahih al-Bukhari (English)'],
    bookCount: 97, // Kitab
    totalVerses: 7589, // hadith
    direction: 'rtl',
  },
  muslim: {
    name: 'Sahih Muslim',
    originalLanguage: 'arabic',
    englishTranslations: ['Sahih Muslim (English)'],
    bookCount: 46, // Kitab
    totalVerses: 7563, // hadith
    direction: 'rtl',
  },
  nt: {
    name: 'New Testament',
    originalLanguage: 'greek',
    englishTranslations: ['KJV', 'ESV', 'NRSV', 'NIV', 'NKJV', 'NASB'],
    bookCount: 27,
    totalVerses: 7957,
    direction: 'ltr',
  },
  enoch: {
    name: 'Book of Enoch',
    originalLanguage: 'english',
    englishTranslations: ['R.H. Charles'],
    // One book of 108 chapters in Charles's edition. It was declared as five
    // books and 1,061 verses; the ingestion writes one book and 1,011 verses,
    // and the declared figure is what a reader sees before the corpus loads.
    bookCount: 1,
    totalVerses: 1011,
    direction: 'ltr',
  },
  gita: {
    name: 'Bhagavad Gita',
    originalLanguage: 'sanskrit',
    englishTranslations: ['Swami Swarupananda (1909, Public Domain)', 'Edwin Arnold (1885, Public Domain)'],
    bookCount: 1,
    totalVerses: 700,
    direction: 'ltr',
  },
  dhammapada: {
    name: 'Dhammapada',
    originalLanguage: 'pali',
    englishTranslations: ['F. Max Müller (1881, Public Domain)'],
    bookCount: 1,
    totalVerses: 423,
    direction: 'ltr',
  },
  tao: {
    name: 'Tao Te Ching',
    originalLanguage: 'chinese',
    englishTranslations: ['James Legge (1891, Public Domain)'],
    bookCount: 1,
    totalVerses: 81,
    direction: 'ltr',
  },
};

export const THEME_TAXONOMY = [
  // Divine Attributes
  'mercy', 'compassion', 'justice', 'wrath', 'forgiveness', 'love', 'power',
  'knowledge', 'wisdom', 'sovereignty', 'holiness', 'faithfulness',
  // Covenant & Law
  'covenant', 'law', 'commandment', 'obedience', 'sin', 'repentance', 'atonement',
  'sacrifice', 'purity', 'righteousness',
  // Salvation & Eschatology
  'salvation', 'redemption', 'resurrection', 'judgment', 'heaven', 'hell',
  'afterlife', 'messiah', 'kingdom', 'eternal_life',
  // Practice & Ritual
  'prayer', 'worship', 'fasting', 'pilgrimage', 'charity', 'almsgiving',
  'ritual', 'ceremony', 'sabbath', 'festival',
  // Ethics & Virtue
  'humility', 'patience', 'gratitude', 'trust', 'honesty', 'kindness', 'generosity',
  // Narrative & Figures
  'creation', 'adam', 'noah', 'abraham', 'moses', 'david', 'solomon',
  'jesus', 'muhammad', 'prophets', 'angels', 'satan',
  // Community & Society
  'community', 'family', 'marriage', 'parenthood', 'neighbor', 'stranger',
  'poor', 'orphan', 'widow', 'governance',
  // Cosmology & Nature
  'earth', 'light', 'darkness', 'water', 'fire',
  'wind', 'stars', 'animals', 'plants',
] as const;

export type Theme = (typeof THEME_TAXONOMY)[number];

// ============================================================================
// Recommendation Weights
// ============================================================================

/**
 * How much each dimension is allowed to move the composite.
 *
 * Three of these four active dimensions are independent measurements of a pair of
 * passages. The fourth is not, and the weights say so.
 *
 * `thematic` and `theological` read the same thing — the theme label overlap — at
 * two different scales. Giving them 0.30 and 0.20 counted one keyword classifier
 * as half the score, which is why the old composite put a passage's fate on how
 * many of the 84 taxonomy keywords a verse happened to contain. `theological` is
 * kept at 0.10 rather than deleted so the reader can see the overlap in the
 * breakdown instead of being asked to trust it.
 *
 * `historical` is weighted zero because with no model available it was a
 * hardcoded table of corpus-pair proximities: every NT-to-Talmud pair scored
 * exactly 0.35 and every same-corpus pair exactly 0.6, regardless of the passages.
 * That is an editorial opinion wearing a decimal point, and 0.15 of the composite
 * was spent on it. It still appears in the breakdown, so the dimension is visible
 * rather than quietly deleted, and it carries nothing until something real can
 * measure it.
 */
export const DEFAULT_WEIGHTS: RecommendationWeights = {
  thematic: 0.3,
  linguistic: 0.3,
  historical: 0,
  narrative: 0.3,
  theological: 0.1,
};

// ============================================================================
// Lexicon
// ============================================================================

/**
 * One published dictionary's entry for a word.
 *
 * Reference data, never generated: these senses were written by lexicographers,
 * and `lexicon` and `source` name the dictionary so the reader can see whose
 * definition they are reading.
 */
export const LexiconEntrySchema = z.object({
  headword: z.string(),
  lexicon: z.string(),
  language: z.string(),
  transliteration: z.string().nullable().default(null),
  strongNumber: z.string().nullable().default(null),
  morphology: z.string().nullable().default(null),
  senses: z.array(z.object({ definition: z.string() })),
  source: z.string().nullable().default(null),
});
export type LexiconEntry = z.infer<typeof LexiconEntrySchema>;

export const SemiticCognateSchema = z.object({
  arabicRoot: z.string(),
  hebrewRoot: z.string(),
  gloss: z.string(),
  arabicForm: z.string(),
  hebrewForm: z.string(),
});
export type SemiticCognate = z.infer<typeof SemiticCognateSchema>;

export const LexiconLookupSchema = z.object({
  /** The word as looked up, with pointing/diacritics stripped. */
  word: z.string(),
  /** Detected script / language for the lookup. */
  language: z.enum(['hebrew', 'aramaic', 'arabic', 'greek', 'sanskrit', 'chinese', 'english']).optional(),
  entries: z.array(LexiconEntrySchema),
  /** Attested Semitic cognate roots when looking up Arabic or Hebrew/Aramaic. */
  cognates: z.array(SemiticCognateSchema).optional(),
  /** True when the answer came from the cache rather than an upstream dictionary. */
  cached: z.boolean(),
  /** True when no dictionary carries this word. A real answer, not an error. */
  notFound: z.boolean(),
});
export type LexiconLookup = z.infer<typeof LexiconLookupSchema>;

// Citation parsing lives in its own module; re-exported so both apps have one path.
export { parseCitation, isUnambiguousCitation, type CitationMatch } from './citation.js';
export const CrossExaminationResponseSchema = z.object({
  query: z.string(),
  // A corpus with no answer is simply absent, so the keys are optional. Zod 4's
  // z.record over an enum infers every key as required; partialRecord is the
  // shape the response actually has.
  resultsByCorpus: z.partialRecord(TextIdSchema, z.object({
    verdict: CorpusVerdictSchema,
    /** Optional per-corpus provenance; absent means the response-level source. */
    source: ScoreSourceSchema.optional(),
    /** Optional per-corpus provenance; populated with the response-level source. */
    provenance: ScoreSourceSchema.optional(),
    /** Optional per-corpus method; absent means the response-level source's method. */
    method: JudgeMethodSchema.optional(),
    /** Why a corpus has no judgeable passages, when it is silent for that reason. */
    silentReason: z.enum(['no_relevant_passages', 'no_passages_returned']).optional(),
    passages: z.array(SearchResultSchema),
  })),
  source: ScoreSourceSchema,
  /** Canonical method, populated from the same source as `provenance`. */
  method: JudgeMethodSchema.optional(),
  /** Canonical provenance for the overall result. */
  provenance: ScoreSourceSchema.optional(),
});
export type CrossExaminationResponse = z.infer<typeof CrossExaminationResponseSchema>;

// ============================================================================
// Weighing an input against the corpora
// ============================================================================

/** What one passage does to the input, in a closed vocabulary. */
export const WeighPassageStanceSchema = z.enum([
  'supports',
  'contradicts',
  'qualifies',
  /** Shares vocabulary with the input but says nothing about it. */
  'mentions',
  'unrelated',
  'affirms',
  'denies',
  'answers',
  'partial',
]);
export type WeighPassageStance = z.infer<typeof WeighPassageStanceSchema>;

/** Whether the reader typed a claim, a yes/no question, or an open question. */
export const WeighInputKindSchema = z.enum(['statement', 'yes_no_question', 'open_question']);
export type WeighInputKind = z.infer<typeof WeighInputKindSchema>;

/** Overall reading: statements are supported or contradicted, questions addressed. */
export const WeighOverallSchema = z.enum([
  'supported',
  'mixed',
  'contradicted',
  'addressed',
  'unaddressed',
  'unknown',
]);
export type WeighOverall = z.infer<typeof WeighOverallSchema>;

export const WeighEvidenceCalculationSchema = z.object({
  matchedTerms: z.array(z.string()).optional(),
  totalTerms: z.number().int().nonnegative().optional(),
  gateProbability: z.number().min(0).max(1).optional(),
  rawChoiceProbability: z.number().min(0).max(1).optional(),
});
export type WeighEvidenceCalculation = z.infer<typeof WeighEvidenceCalculationSchema>;

export const WeighEvidenceSchema = z.object({
  passageKey: z.string(),
  textId: TextIdSchema,
  reference: z.string(),
  /** Verbatim primary-source text. Ilm writes none of this. */
  translation: z.string(),
  originalText: z.string().default(''),
  stance: WeighPassageStanceSchema,
  /** 0-1: how strongly the stance holds, from the judge's own distribution. */
  strength: z.number().min(0).max(1),
  source: ScoreSourceSchema,
  /** Transparent math inputs explaining how this passage's strength was computed. */
  calculation: WeighEvidenceCalculationSchema.optional(),
});
export type WeighEvidence = z.infer<typeof WeighEvidenceSchema>;

export const WeighScoringBreakdownSchema = z.object({
  method: z.enum(['jev_choice_noul', 'laya_choice_noul', 'derived_lexical_overlap']),
  supportTotal: z.number().nonnegative(),
  contradictTotal: z.number().nonnegative(),
  qualifyTotal: z.number().nonnegative(),
  mentionTotal: z.number().nonnegative(),
  mixedThreshold: z.number().min(0).max(1),
  passagesExamined: z.number().int().nonnegative(),
  traditionsAddressed: z.number().int().nonnegative(),
  formula: z.enum(['support_vs_contradict_sum', 'literal_term_overlap', 'corpus_addressed_gate']),
});
export type WeighScoringBreakdown = z.infer<typeof WeighScoringBreakdownSchema>;

export const WeighFigureCorpusSchema = z.object({
  textId: TextIdSchema,
  mentions: z.number().int().nonnegative(),
  /** Honest corpus unit ('surah' for Quran, 'verse' for other corpora). */
  unit: z.string(),
  /** Alternate surface forms used in this corpus (e.g. موسى, משה, Μωϋσῆς). */
  forms: z.array(z.string()),
});
export type WeighFigureCorpus = z.infer<typeof WeighFigureCorpusSchema>;

export const WeighFigureBreakdownSchema = z.object({
  slug: z.string(),
  name: z.string(),
  totalMentions: z.number().int().nonnegative(),
  corpora: z.array(WeighFigureCorpusSchema),
});
export type WeighFigureBreakdown = z.infer<typeof WeighFigureBreakdownSchema>;

export const WeighTraditionSchema = z.object({
  textId: TextIdSchema,
  verdict: CorpusVerdictSchema,
  /** Probability that this tradition addresses the input at all, 0-1. */
  addressed: z.number().min(0).max(1),
  /** stance -> passage count, for the navigation rollup. */
  counts: z.record(z.string(), z.number().int().nonnegative()),
  evidence: z.array(WeighEvidenceSchema),
});
export type WeighTradition = z.infer<typeof WeighTraditionSchema>;

export const WeighClaimStructureSchema = z.enum([
  'simple',
  'universal',
  'comparative',
  'conditional',
  'quantitative_figure',
]);
export type WeighClaimStructure = z.infer<typeof WeighClaimStructureSchema>;

export const WeighAnchorSchema = z.object({
  passageKey: z.string(),
  textId: TextIdSchema,
  reference: z.string(),
  strength: z.number().min(0).max(1),
});
export type WeighAnchor = z.infer<typeof WeighAnchorSchema>;

export const WeighReasoningSchema = z.object({
  claimStructure: WeighClaimStructureSchema,
  /** Literal English counter-terms used to steelman opposition (never translated). */
  counterSearchTerms: z.array(z.string()),
  /** Polarity map version used (from apps/api/src/services/weigh-reasoning/polarities.json). */
  polarityVersion: z.string().optional(),
  /** Share of addressed traditions leaning supporting vs. opposing (0-1); not a measure of truth. */
  traditionAlignmentScore: z.number().min(0).max(1),
  traditionAlignment: z.object({
    supporting: z.array(TextIdSchema),
    opposing: z.array(TextIdSchema),
    qualified: z.array(TextIdSchema),
    silent: z.array(TextIdSchema),
  }),
  /** Traditions where counter-retrieval ran but no counter-passage cleared the 0.60 relevance floor. */
  counterSilentTraditions: z.array(TextIdSchema).optional(),
  strongestFor: WeighAnchorSchema.nullable(),
  strongestAgainst: WeighAnchorSchema.nullable(),
});
export type WeighReasoning = z.infer<typeof WeighReasoningSchema>;

export const WeighResponseSchema = z.object({
  input: z.string(),
  inputKind: WeighInputKindSchema,
  overall: WeighOverallSchema,
  traditions: z.array(WeighTraditionSchema),
  source: ScoreSourceSchema,
  tookMs: z.number().int().nonnegative(),
  /** Canonical judge/derivation method; populated from `scoring.method`. */
  method: JudgeMethodSchema.optional(),
  /** Canonical provenance for the overall verdict (same vocabulary as `source`). */
  provenance: ScoreSourceSchema.optional(),
  /** Structured math explaining how `overall` and per-passage strengths were calculated. */
  scoring: WeighScoringBreakdownSchema.optional(),
  /** Verified cross-tradition figure mention counts & alternate names when a tracked figure is named. */
  figureBreakdown: WeighFigureBreakdownSchema.optional(),
  /** Structured zero-prose reasoning: claim structure, counter-terms, alignment & anchors. */
  reasoning: WeighReasoningSchema.optional(),
});
export type WeighResponse = z.infer<typeof WeighResponseSchema>;

export const WeighRequestSchema = z.object({
  input: z.string().trim().min(2).max(1000),
  /** Which traditions to weigh. Omitted means every tradition. */
  texts: z.array(TextIdSchema).max(TextIdSchema.options.length).optional(),
  /** Passages examined per tradition. */
  limit: z.number().int().min(1).max(5).default(3),
});
export type WeighRequest = z.infer<typeof WeighRequestSchema>;

// ============================================================================
// Monetization: Scholar Sync & Developer API Licenses
// ============================================================================

export const LicenseTierSchema = z.enum(['scholar', 'developer', 'institution', 'researcher']);
export type LicenseTier = z.infer<typeof LicenseTierSchema>;

export const LicenseStatusSchema = z.enum(['active', 'revoked', 'expired']);
export type LicenseStatus = z.infer<typeof LicenseStatusSchema>;

export const LicenseInfoSchema = z.object({
  id: z.string(),
  keyPrefix: z.string(),
  tier: LicenseTierSchema,
  email: z.string().nullable(),
  workspaceUserId: z.string(),
  status: LicenseStatusSchema,
  rateLimitPerMin: z.number().int().positive(),
  requestsUsed: z.number().int().nonnegative(),
  /** MCP tool calls allowed per UTC day; zero means unlimited. */
  dailyQuota: z.number().int().nonnegative(),
  /** Expensive API route calls allowed per UTC day; zero means unlimited. */
  apiDailyQuota: z.number().int().nonnegative().optional(),
  /** MCP tool calls allowed per UTC month; zero means unlimited. */
  monthlyQuota: z.number().int().nonnegative().default(0),
  /** Read-only MCP calls allowed per UTC month; zero means unlimited. */
  readOnlyQuota: z.number().int().nonnegative().optional(),
  /** Savant/deep-read calls allowed per UTC month; zero means unlimited. */
  savantQuota: z.number().int().nonnegative().optional(),
  /** True for self-serve free developer keys. */
  isFree: z.boolean().default(false),
  /** Current-month usage, when the client enriched the license. */
  monthlyUsage: z.number().int().nonnegative().optional(),
  /** Read-only calls used this month, when enriched. */
  readOnlyUsage: z.number().int().nonnegative().optional(),
  /** Savant/deep-read calls used this month, when enriched. */
  savantUsage: z.number().int().nonnegative().optional(),
  /** Savant allowance remaining, when enriched. */
  savantRemaining: z.number().int().nonnegative().optional(),
  /** Square subscription linked to this key, if any. */
  squareSubscriptionId: z.string().nullable(),
  expiresAt: z.string().nullable(),
  createdAt: z.string(),
});
export type LicenseInfo = z.infer<typeof LicenseInfoSchema>;

/**
 * How much of the long-context Savant allowance a caller has left.
 *
 * `tier` is the entitlement that decided the limit, not the caller's whole
 * account state: an anonymous reader is `anonymous`, an activated key is its
 * own tier. `period` is `YYYY-MM` for monthly allowances and `lifetime` for the
 * Researcher pool, which never resets.
 */
export const SavantQuotaSchema = z.object({
  tier: z.enum(['anonymous', 'scholar', 'developer', 'researcher']),
  period: z.string(),
  used: z.number().int().nonnegative(),
  /** Extra reads granted for this period (the donation pressure valve). */
  bonus: z.number().int().nonnegative(),
  limit: z.number().int().nonnegative(),
  remaining: z.number().int().nonnegative(),
  /** ISO instant the monthly allowance resets; null for a lifetime pool. */
  resetAt: z.string().nullable(),
  exhausted: z.boolean(),
  /** False when no database is available to count against (pack-only mode). */
  enforced: z.boolean(),
});
export type SavantQuota = z.infer<typeof SavantQuotaSchema>;

export const WorkspaceBundleSchema = z.object({
  version: z.literal(1),
  exportedAt: z.string(),
  collections: z.array(z.object({ name: z.string().min(1).max(60) })).default([]),
  savedPassages: z
    .array(
      z.object({
        passageKey: PassageKeySchema,
        collectionName: z.string().nullable().optional(),
      })
    )
    .default([]),
  journeys: z
    .array(
      z.object({
        name: z.string().min(1).max(80),
        description: z.string().nullable().optional(),
        nodes: z.array(
          z.object({
            passageKey: PassageKeySchema,
            position: z.number().int().nonnegative(),
            note: z.string().nullable().optional(),
          })
        ),
      })
    )
    .default([]),
});
export type WorkspaceBundle = z.infer<typeof WorkspaceBundleSchema>;


// ============================================================================
// One-Shot Scripture & Citation Audit (Zero Prose)
// ============================================================================

export const CitationVerificationVerdictSchema = z.enum([
  'verified_exact',
  'verified_paraphrase',
  'mismatch',
  'citation_verified_no_quote',
  'citation_not_found',
]);
export type CitationVerificationVerdict = z.infer<typeof CitationVerificationVerdictSchema>;

export const VerseRangeSchema = z.object({
  startVerse: z.number().int().positive(),
  endVerse: z.number().int().positive(),
});
export type VerseRange = z.infer<typeof VerseRangeSchema>;

export const TextAuditItemSchema = z.object({
  rawCitation: z.string(),
  citation: z.string(),
  verdict: CitationVerificationVerdictSchema,
  resolvedPassageKey: z.string().nullable(),
  resolvedPassageKeys: z.array(z.string()).default([]),
  verseRange: VerseRangeSchema.nullable().optional(),
  url: z.string().nullable(),
  reference: z.string().nullable(),
  textId: z.string().nullable(),
  originalText: z.string().nullable(),
  primaryTranslation: z.string().nullable(),
  matchedTranslationName: z.string().nullable(),
  claimedQuote: z.string().nullable(),
  contextSnippet: z.string(),
  substringMatch: z.boolean(),
  tokenOverlap: z.number().nullable(),
  zeroProse: z.literal(true),
});
export type TextAuditItem = z.infer<typeof TextAuditItemSchema>;

export const TextAuditSummarySchema = z.object({
  totalCitations: z.number().int().nonnegative(),
  verifiedExact: z.number().int().nonnegative(),
  verifiedParaphrase: z.number().int().nonnegative(),
  mismatch: z.number().int().nonnegative(),
  citationOnly: z.number().int().nonnegative(),
  notFound: z.number().int().nonnegative(),
  corporaTouched: z.array(z.string()),
});
export type TextAuditSummary = z.infer<typeof TextAuditSummarySchema>;

export const TextAuditResultSchema = z.object({
  summary: TextAuditSummarySchema,
  items: z.array(TextAuditItemSchema),
  truncated: z.boolean(),
  zeroProse: z.literal(true),
});
export type TextAuditResult = z.infer<typeof TextAuditResultSchema>;

export interface QuoteDiffToken {
  text: string;
  matched: boolean;
  isWord: boolean;
}

const QUOTE_DIFF_STOP_WORDS = new Set([
  'the', 'and', 'of', 'to', 'in', 'a', 'is', 'it', 'that', 'for', 'on', 'with',
  'as', 'be', 'by', 'at', 'from', 'or', 'an', 'are', 'was', 'were', 'this',
  'not', 'but', 'have', 'has', 'had', 'he', 'she', 'they', 'we', 'you', 'i',
]);

function normalizeQuoteToken(input: string): string {
  return input
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\u0590-\u05ff\u0600-\u06ff\u0370-\u03ff\u0900-\u097f\u4e00-\u9fff\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Deterministic word-level lexical diff between a claimed quote and a verbatim
 * reference text. Preserves original spacing and punctuation so callers can
 * render the quote inline with unmatched significant words highlighted.
 */
export function diffQuoteTokens(claimedQuote: string, referenceText: string): QuoteDiffToken[] {
  const refWords = new Set(
    normalizeQuoteToken(referenceText)
      .split(' ')
      .filter(Boolean)
  );

  const parts = claimedQuote.split(/(\s+)/);
  return parts
    .filter((part) => part.length > 0)
    .map((part) => {
      if (/^\s+$/.test(part)) {
        return { text: part, matched: true, isWord: false };
      }
      const norm = normalizeQuoteToken(part);
      if (!norm) {
        return { text: part, matched: true, isWord: false };
      }
      const subTokens = norm.split(' ').filter(Boolean);
      const significant = subTokens.filter((w) => w.length >= 2 && !QUOTE_DIFF_STOP_WORDS.has(w));
      const toCheck = significant.length > 0 ? significant : subTokens;
      const matched = toCheck.every((w) => refWords.has(w));
      return { text: part, matched, isWord: true };
    });
}

// ============================================================================
// Zero-RAG Whole-Canon Research (Powered by SubQ Savant)
// ============================================================================

export const SavantScopeIdSchema = z.enum([
  'eastern-enoch',
  'gospels',
  'quran',
  'torah',
  'nt',
  'all-compact',
]);
export type SavantScopeId = z.infer<typeof SavantScopeIdSchema>;

export const SavantEvidenceRoleSchema = z.enum([
  'direct',
  'metaphor',
  'narrative',
  'counterpoint',
  'allusion',
]);
export type SavantEvidenceRole = z.infer<typeof SavantEvidenceRoleSchema>;

export const SavantScopeInfoSchema = z.object({
  id: SavantScopeIdSchema,
  label: z.string(),
  description: z.string(),
  approxPassages: z.number().int().positive(),
  approxTokens: z.number().int().positive(),
  textIds: z.array(TextIdSchema),
});
export type SavantScopeInfo = z.infer<typeof SavantScopeInfoSchema>;

export const SavantFindingSchema = z.object({
  passageKey: z.string(),
  textId: TextIdSchema,
  book: z.string(),
  chapter: z.number().int(),
  verse: z.number().int(),
  reference: z.string(),
  url: z.string(),
  originalText: z.string().nullable(),
  translation: z.string(),
  role: SavantEvidenceRoleSchema,
  confidence: z.number().min(0).max(1),
  matchedSpan: z.string().nullable(),
});
export type SavantFinding = z.infer<typeof SavantFindingSchema>;

export const SavantDistributionBucketSchema = z.object({
  label: z.string(),
  count: z.number().int().nonnegative(),
  textId: TextIdSchema,
});
export type SavantDistributionBucket = z.infer<typeof SavantDistributionBucketSchema>;

export const SavantTelemetrySchema = z.object({
  model: z.string().nullable(),
  passagesRead: z.number().int().nonnegative(),
  inputTokens: z.number().int().nonnegative(),
  cachedInputTokens: z.number().int().nonnegative(),
  outputTokens: z.number().int().nonnegative(),
  latencyMs: z.number().int().nonnegative(),
  cached: z.boolean(),
  estimatedCostUsd: z.number().nonnegative(),
});
export type SavantTelemetry = z.infer<typeof SavantTelemetrySchema>;

export const SavantDeepReadResultSchema = z.object({
  scope: SavantScopeIdSchema,
  scopeLabel: z.string(),
  query: z.string(),
  verdict: z.enum(['addressed', 'partial', 'unaddressed']),
  source: z.enum(['savant', 'derived']),
  fallbackReason: z.string().nullable(),
  findings: z.array(SavantFindingSchema),
  distribution: z.array(SavantDistributionBucketSchema),
  telemetry: SavantTelemetrySchema,
  zeroProse: z.literal(true),
});
export type SavantDeepReadResult = z.infer<typeof SavantDeepReadResultSchema>;

// ============================================================================
// PRODUCTION OBSERVABILITY (GET /api/admin/observability)
// ============================================================================

export type SavantFallbackCategory =
  | 'none'
  | 'rate_limit'
  | 'budget'
  | 'timeout'
  | 'circuit_open'
  | 'unavailable'
  | 'error';

export interface EndpointSnapshot {
  route: string;
  calls: number;
  errors: number;
  errorRate: number;
  p50Ms: number;
  p95Ms: number;
}

export interface SavantScopeSnapshot {
  scope: string;
  calls: number;
  savantCalls: number;
  derivedCalls: number;
  cachedResponses: number;
  inputTokens: number;
  cachedInputTokens: number;
  cacheHitRatio: number;
  lastCacheHitRatio: number;
  totalCostUsd: number;
  avgCostUsd: number;
  p50Ms: number;
  p95Ms: number;
  fallbacks: Record<SavantFallbackCategory, number>;
}

export interface ObservabilitySnapshot {
  uptimeSeconds: number;
  savant: {
    totalCalls: number;
    totalCostUsd: number;
    overallCacheHitRatio: number;
    fallbacks: Record<SavantFallbackCategory, number>;
    byScope: SavantScopeSnapshot[];
  };
  rateLimits: {
    totalHits: number;
    byRoute: Array<{ route: string; hits: number }>;
  };
  endpoints: EndpointSnapshot[];
}

export { CORPUS_MANIFEST } from './corpus-manifest';
export type { CorpusManifest } from './corpus-manifest';

