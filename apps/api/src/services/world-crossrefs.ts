/**
 * Pure, deterministic thematic + lexical cross-reference selector for
 * Wave 1 World Traditions (Bhagavad Gita, Dhammapada, Tao Te Ching).
 *
 * Zero generated prose: every proposed edge is grounded in shared database
 * themes and shared non-stopword content terms, tagged `detectedBy: 'derived'`.
 */

const STOPWORDS = new Set([
  'the', 'and', 'for', 'that', 'with', 'from', 'this', 'they', 'have', 'which',
  'will', 'your', 'their', 'what', 'when', 'where', 'there', 'into', 'unto',
  'upon', 'shall', 'should', 'would', 'could', 'them', 'then', 'than', 'who',
  'whom', 'whose', 'been', 'being', 'were', 'was', 'are', 'not', 'but', 'all',
  'one', 'out', 'his', 'her', 'him', 'she', 'you', 'our', 'who', 'not', 'has',
  'had', 'may', 'can', 'let', 'nor', 'too', 'own', 'man', 'men', 'people',
  'said', 'say', 'says', 'come', 'comes', 'goes', 'made', 'make', 'like',
  'even', 'only', 'also', 'such', 'more', 'most', 'very', 'much', 'many',
  'those', 'these', 'does', 'did', 'doing', 'done', 'about', 'after', 'before',
  'between', 'through', 'during', 'without', 'within', 'against', 'among',
  'because', 'while', 'never', 'always', 'every', 'other', 'another',
]);

export interface LinkablePassage {
  id: string;
  passageKey: string;
  textId: string;
  translation: string;
  themes: Array<{ themeId: string; score: number }>;
}

export interface ProposedCrossRef {
  sourcePassageId: string;
  targetPassageId: string;
  type: 'thematic';
  strength: number;
  direction: 'bidirectional';
  detectedBy: 'derived';
  notes: string;
}

export function extractConceptTokens(text: string): Set<string> {
  const words = text
    .toLowerCase()
    .replace(/[^a-z\s]/g, ' ')
    .split(/\s+/);
  const out = new Set<string>();
  for (const w of words) {
    if (w.length >= 4 && !STOPWORDS.has(w)) {
      out.add(w);
    }
  }
  return out;
}

export function computeThematicEdgeScore(
  aThemes: ReadonlyMap<string, number>,
  bThemes: ReadonlyMap<string, number>,
  aTokens: ReadonlySet<string>,
  bTokens: ReadonlySet<string>
): { score: number; sharedThemes: string[]; sharedTerms: string[] } {
  const sharedThemes: string[] = [];
  let themeWeightSum = 0;

  for (const [theme, scoreA] of aThemes.entries()) {
    const scoreB = bThemes.get(theme);
    if (scoreB !== undefined) {
      sharedThemes.push(theme);
      themeWeightSum += Math.min(scoreA, scoreB);
    }
  }

  if (sharedThemes.length === 0) {
    return { score: 0, sharedThemes: [], sharedTerms: [] };
  }

  const unionThemes = new Set([...aThemes.keys(), ...bThemes.keys()]).size;
  const themeJaccard = unionThemes > 0 ? sharedThemes.length / unionThemes : 0;
  const avgMinThemeScore = themeWeightSum / sharedThemes.length;

  const sharedTerms: string[] = [];
  for (const tok of aTokens) {
    if (bTokens.has(tok)) sharedTerms.push(tok);
  }
  sharedTerms.sort();

  const lexicalBoost = Math.min(0.32, sharedTerms.length * 0.08);
  const multiThemeBoost = sharedThemes.length >= 2 ? 0.14 : 0;

  const raw = 0.42 * themeJaccard + 0.24 * avgMinThemeScore + multiThemeBoost + lexicalBoost;
  const score = Math.round(Math.min(0.95, Math.max(0, raw)) * 1000) / 1000;

  return { score, sharedThemes: sharedThemes.sort(), sharedTerms };
}

export function selectWorldCrossRefCandidates(
  worldPassages: readonly LinkablePassage[],
  anchorPassages: readonly LinkablePassage[],
  options: {
    maxPerWorldPassage?: number;
    minScore?: number;
    maxAnchorsPerTheme?: number;
  } = {}
): ProposedCrossRef[] {
  const maxPerWorldPassage = options.maxPerWorldPassage ?? 4;
  const minScore = options.minScore ?? 0.48;
  const maxAnchorsPerTheme = options.maxAnchorsPerTheme ?? 60;

  // Build inverted index of anchor passages by themeId (top scored anchors per theme)
  const anchorsByTheme = new Map<string, Array<{ passage: LinkablePassage; themeScore: number }>>();
  const anchorMeta = new Map<string, { themes: Map<string, number>; tokens: Set<string> }>();

  for (const anchor of anchorPassages) {
    if (anchor.themes.length === 0) continue;
    const tMap = new Map<string, number>();
    for (const t of anchor.themes) {
      tMap.set(t.themeId, t.score);
      const list = anchorsByTheme.get(t.themeId) ?? [];
      list.push({ passage: anchor, themeScore: t.score });
      anchorsByTheme.set(t.themeId, list);
    }
    anchorMeta.set(anchor.id, { themes: tMap, tokens: extractConceptTokens(anchor.translation) });
  }

  // Cap each theme bucket to highest-scoring anchors so runtime stays fast and crisp
  for (const [themeId, list] of anchorsByTheme.entries()) {
    list.sort((a, b) => b.themeScore - a.themeScore);
    if (list.length > maxAnchorsPerTheme) {
      anchorsByTheme.set(themeId, list.slice(0, maxAnchorsPerTheme));
    }
  }

  const seenPairs = new Set<string>();
  const proposed: ProposedCrossRef[] = [];

  for (const world of worldPassages) {
    if (world.themes.length === 0) continue;
    const wThemes = new Map(world.themes.map((t) => [t.themeId, t.score]));
    const wTokens = extractConceptTokens(world.translation);

    // Gather unique cross-corpus anchor candidates sharing at least one theme
    const candidateMap = new Map<string, LinkablePassage>();
    for (const t of world.themes) {
      const bucket = anchorsByTheme.get(t.themeId);
      if (!bucket) continue;
      for (const entry of bucket) {
        if (entry.passage.id === world.id) continue;
        if (entry.passage.textId === world.textId) continue;
        candidateMap.set(entry.passage.id, entry.passage);
      }
    }

    const scored: Array<{
      target: LinkablePassage;
      score: number;
      sharedThemes: string[];
      sharedTerms: string[];
    }> = [];

    for (const target of candidateMap.values()) {
      const meta = anchorMeta.get(target.id);
      if (!meta) continue;
      const res = computeThematicEdgeScore(wThemes, meta.themes, wTokens, meta.tokens);
      // Require strong grounding: either >=2 shared themes or >=1 shared theme with >=2 shared terms
      const grounded = res.sharedThemes.length >= 2 || (res.sharedThemes.length >= 1 && res.sharedTerms.length >= 2);
      if (grounded && res.score >= minScore) {
        scored.push({ target, ...res });
      }
    }

    scored.sort((a, b) => b.score - a.score);

    // Diversity cap: at most 1 edge per target tradition per world passage
    const usedCorpora = new Set<string>();
    let picked = 0;
    for (const item of scored) {
      if (picked >= maxPerWorldPassage) break;
      if (usedCorpora.has(item.target.textId)) continue;

      const pairKey =
        world.id < item.target.id
          ? `${world.id}|${item.target.id}`
          : `${item.target.id}|${world.id}`;
      if (seenPairs.has(pairKey)) continue;

      seenPairs.add(pairKey);
      usedCorpora.add(item.target.textId);
      picked += 1;

      const themeList = item.sharedThemes.slice(0, 4).join(', ');
      const termList = item.sharedTerms.slice(0, 4).join(', ');
      const notes = termList
        ? `Shared themes: ${themeList} · terms: ${termList}`
        : `Shared themes: ${themeList}`;

      proposed.push({
        sourcePassageId: world.id,
        targetPassageId: item.target.id,
        type: 'thematic',
        strength: item.score,
        direction: 'bidirectional',
        detectedBy: 'derived',
        notes,
      });
    }
  }

  return proposed;
}
