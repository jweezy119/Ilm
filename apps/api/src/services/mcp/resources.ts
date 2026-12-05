/**
 * MCP Resources & Resource Templates (`resources/list`, `resources/templates/list`, `resources/read`)
 *
 * Exposes Ilm's primary-source corpus catalog, Central Brain telemetry, passages,
 * shared figures, and published lexicons as direct `ilm://` URIs.
 */

import { getCorpusStats, getPassageByKey, resolvePassage } from '../passage';
import { getBrainStats } from '../brain';
import { getFigure, listFigures } from '../figures';
import { lookupWord } from '../lexicon';
import { boundedString, safeDecodeParam } from '../../lib/security';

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
      'Live verse counts, scripts, and canonical passageKey grammar across Quran, Torah, Talmud (Mishnah), Old Testament, New Testament, and Enoch.',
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
];

export const MCP_RESOURCE_TEMPLATES: McpResourceTemplateDefinition[] = [
  {
    uriTemplate: 'ilm://passage/{passageKey}',
    name: 'Verbatim Sacred Passage',
    description:
      'Read any of the 46,464 primary-source passages directly by canonical key (e.g. ilm://passage/quran:2:1:255 or ilm://passage/nt:John:3:16).',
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

  if (cleanUri.startsWith('ilm://passage/')) {
    const rawKey = boundedString(safeDecodeParam(cleanUri.slice('ilm://passage/'.length)), 200);
    if (!rawKey) return null;
    const passage = (await getPassageByKey(rawKey)) ?? (await resolvePassage(rawKey));
    if (!passage) return null;
    return jsonContent(cleanUri, passage);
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
