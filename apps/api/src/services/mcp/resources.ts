/**
 * MCP Resources & Resource Templates (`resources/list`, `resources/templates/list`, `resources/read`)
 *
 * Exposes Ilm's primary-source corpus catalog, Central Brain telemetry, passages,
 * shared figures, and published lexicons as direct `ilm://` URIs.
 */

import { CORPUS_MANIFEST } from '@ilm/shared';
import { getCorpusStats, getPassageByKey, resolvePassage } from '../passage';
import { getBrainStats } from '../brain';
import { getFigure, listFigures } from '../figures';
import { lookupWord } from '../lexicon';
import { boundedString, safeDecodeParam } from '../../lib/security';
import { passageWebUrl } from './tools';

const passages = CORPUS_MANIFEST.passagesCount.toLocaleString('en-US');
const traditions = CORPUS_MANIFEST.traditionsCount;
const texts = CORPUS_MANIFEST.textsCount;

const ILM_SKILL_MARKDOWN = `# Ilm Scripture Research Skill

Use Ilm's hosted MCP server (${passages} primary-source passages from ${texts} texts in ${traditions} traditions: Quran, Torah, Talmud/Mishnah, Old Testament, New Testament, 1 Enoch, Sahih al-Bukhari, Sahih Muslim, Bhagavad Gita, Dhammapada, and Tao Te Ching) with zero generated commentary.

## Grounding Rules
1. Never quote scripture from memory — call \`ilm_verify_citation\` or \`ilm_get_passage\` first.
2. Check ±2 verses of surrounding context via \`ilm_get_chapter_context\` before relying on a single verse.
3. Preserve canonical \`passageKey\` (e.g. \`quran:2:1:255\`, \`nt:John:3:16\`, \`gita:bhagavad-gita:2:47\`), clickable \`url\`, and provenance (\`jev | laya | local | derived\`).
4. When a corpus verdict is \`unaddressed\`, report that silence honestly instead of forcing a weak match.
5. Pass already-read keys in \`excludeKeys\` on \`ilm_search_passages\` to dig deeper without duplicates.
6. Use \`ilm_weigh\` to weigh a claim per tradition with closed-set stances (\`supports | contradicts | qualifies | unrelated\`).
7. Use \`ilm_audit_text\` to extract and verify every scripture citation and quote inside an article, transcript, or draft in one call.
`;

export interface McpResourceDefinition {
  uri: string;
  name: string;
  description: string;
  mimeType: string;
}

export interface McpResourceTemplateDefinition {
  uriTemplate: string;
  name: string;
  description: string;
  mimeType: string;
}

export const MCP_RESOURCES: McpResourceDefinition[] = [
  {
    uri: 'ilm://corpora',
    name: 'Ilm Sacred Text Corpora Catalog',
    description:
      `Live verse counts, scripts, and canonical passageKey grammar across ${texts} texts in ${traditions} traditions (Quran, Torah, Talmud/Mishnah, Old Testament, New Testament, 1 Enoch, Sahih al-Bukhari, Sahih Muslim, Bhagavad Gita, Dhammapada, and Tao Te Ching).`,
    mimeType: 'application/json',
  },
  {
    uri: 'ilm://brain/stats',
    name: 'Ilm Zero-Prose Central Brain Telemetry',
    description:
      'Live counts of permanently remembered neural query judgments, passage links, anonymized study signals, and the zeroProse invariant.',
    mimeType: 'application/json',
  },
  {
    uri: 'ilm://figures',
    name: 'Shared Figures Across Traditions',
    description:
      'Directory of all 11 tracked figures across Arabic, Hebrew, and Greek corpora with corpus mention counts.',
    mimeType: 'application/json',
  },
  {
    uri: 'ilm://skill',
    name: 'Ilm Zero-Hallucination Agent Research Skill',
    description:
      'Concise Markdown grounding instructions for AI agents using Ilm MCP tools (citation verification, context checks, silence honesty, and clickable source links).',
    mimeType: 'text/markdown',
  },
];

export const MCP_RESOURCE_TEMPLATES: McpResourceTemplateDefinition[] = [
  {
    uriTemplate: 'ilm://passage/{passageKey}',
    name: 'Verbatim Sacred Passage',
    description:
      `Read any of the ${passages} primary-source passages directly by canonical key (e.g. ilm://passage/quran:2:1:255, ilm://passage/nt:John:3:16, or ilm://passage/gita:bhagavad-gita:2:47).`,
    mimeType: 'application/json',
  },
  {
    uriTemplate: 'ilm://figure/{slug}',
    name: 'Shared Figure Profile',
    description:
      'Read cross-tradition mentions, original-script forms, and basis citations for a tracked figure (e.g. ilm://figure/abraham).',
    mimeType: 'application/json',
  },
  {
    uriTemplate: 'ilm://lexicon/{word}',
    name: 'Published Multi-Script Lexicon Entry',
    description:
      'Read published dictionary entries (BDB, Jastrow, Klein, Strong, Wiktionary, 1611 KJV) and Semitic cognates for a word (e.g. ilm://lexicon/mercy).',
    mimeType: 'application/json',
  },
];

function jsonContent(uri: string, data: unknown) {
  return {
    contents: [
      {
        uri,
        mimeType: 'application/json',
        text: JSON.stringify(data, null, 2),
      },
    ],
  };
}

export async function readResource(uri: string) {
  const cleanUri = uri.trim().slice(0, 512);

  if (cleanUri === 'ilm://corpora') {
    const stats = await getCorpusStats();
    return jsonContent(cleanUri, {
      zeroProse: true,
      passageKeyGrammar: 'textId:book:chapter:verse (Quran uses surah:1:verse, e.g. quran:2:1:255)',
      corpora: stats,
    });
  }

  if (cleanUri === 'ilm://brain/stats') {
    return jsonContent(cleanUri, await getBrainStats());
  }

  if (cleanUri === 'ilm://figures') {
    return jsonContent(cleanUri, { figures: await listFigures() });
  }

  if (cleanUri === 'ilm://skill') {
    return {
      contents: [
        {
          uri: cleanUri,
          mimeType: 'text/markdown',
          text: ILM_SKILL_MARKDOWN,
        },
      ],
    };
  }

  if (cleanUri.startsWith('ilm://passage/')) {
    const rawKey = boundedString(safeDecodeParam(cleanUri.slice('ilm://passage/'.length)), 200);
    if (!rawKey) return null;
    const passage = (await getPassageByKey(rawKey)) ?? (await resolvePassage(rawKey));
    if (!passage) return null;
    return jsonContent(cleanUri, { ...passage, url: passageWebUrl(passage.passageKey) });
  }

  if (cleanUri.startsWith('ilm://figure/')) {
    const slug = boundedString(safeDecodeParam(cleanUri.slice('ilm://figure/'.length)), 100).toLowerCase();
    if (!slug) return null;
    const figure = await getFigure(slug, 6);
    if (!figure) return null;
    return jsonContent(cleanUri, figure);
  }

  if (cleanUri.startsWith('ilm://lexicon/')) {
    const word = boundedString(safeDecodeParam(cleanUri.slice('ilm://lexicon/'.length)), 64);
    if (!word) return null;
    return jsonContent(cleanUri, await lookupWord(word));
  }

  return null;
}
