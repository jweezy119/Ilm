/**
 * Reusable Scholarly MCP Prompts (`prompts/list`, `prompts/get`)
 *
 * Each prompt guides the host LLM to use Ilm's primary-source tools with strict
 * zero-hallucination, silence-aware, and non-editorializing discipline.
 */

import { CORPUS_MANIFEST } from '@ilm/shared';

const passages = CORPUS_MANIFEST.passagesCount.toLocaleString('en-US');
const traditions = CORPUS_MANIFEST.traditionsCount;
const texts = CORPUS_MANIFEST.textsCount;

export interface McpPromptArgument {
  name: string;
  description: string;
  required?: boolean;
}

export interface McpPromptDefinition {
  name: string;
  description: string;
  arguments: McpPromptArgument[];
}

export const MCP_PROMPTS: McpPromptDefinition[] = [
  {
    name: 'cross_examine_topic',
    description:
      `Cross-examine one question across all ${texts} texts in ${traditions} traditions (Quran, Torah, Talmud/Mishnah, Old Testament, New Testament, 1 Enoch, Sahih al-Bukhari, Sahih Muslim, Bhagavad Gita, Dhammapada, and Tao Te Ching), explicitly reporting silence verdicts, clickable Ilm URLs, and verbatim primary texts.`,
    arguments: [
      {
        name: 'topic',
        description: 'Question or concept to examine across traditions (e.g. "forgiveness of enemies")',
        required: true,
      },
    ],
  },
  {
    name: 'verify_scripture_claims',
    description:
      'Audit a draft text for hallucinated or misquoted scripture citations by verifying every single citation through ilm_verify_citation.',
    arguments: [
      {
        name: 'draft_text',
        description: 'Draft essay, answer, or article containing scripture citations to fact-check',
        required: true,
      },
    ],
  },
  {
    name: 'trace_semitic_root',
    description:
      'Look up a Hebrew, Aramaic, or Arabic word in published reference lexicons, trace its Semitic trilateral root cognates across traditions, and retrieve attesting passages.',
    arguments: [
      {
        name: 'word',
        description: 'Word in Arabic, Hebrew, Aramaic, Greek, or English (e.g. "mercy", "رحمة", "שלום")',
        required: true,
      },
    ],
  },
  {
    name: 'compare_shared_figure',
    description:
      'Compare how one shared figure (e.g. Abraham, Moses, Mary, Jesus, Noah) appears across Arabic, Hebrew, and Greek corpora while respecting attesting vs. polemical stances and exact basis citations.',
    arguments: [
      {
        name: 'figure',
        description: 'Figure slug (abraham, adam, david, enoch, gabriel, jesus, joseph, mary, moses, noah, solomon)',
        required: true,
      },
    ],
  },
  {
    name: 'weigh_claim',
    description:
      'Weigh a statement or question against chosen sacred traditions using ilm_weigh, reporting closed-set stances (supports, contradicts, qualifies, unrelated), clickable Ilm URLs, and honest silence when a tradition is unaddressed.',
    arguments: [
      {
        name: 'claim',
        description: 'Statement or question to weigh (e.g. "Forgiving enemies is required")',
        required: true,
      },
      {
        name: 'traditions',
        description: 'Optional comma-separated tradition IDs (e.g. "quran,nt,gita,dhammapada")',
        required: false,
      },
    ],
  },
];

export function renderPrompt(
  name: string,
  args: Record<string, unknown> = {}
): { description: string; messages: Array<{ role: 'user'; content: { type: 'text'; text: string } }> } | null {
  switch (name) {
    case 'cross_examine_topic': {
      const topic = String(args.topic ?? '').trim();
      if (!topic) return null;
      return {
        description: `Cross-examine "${topic}" across all ${traditions} sacred traditions`,
        messages: [
          {
            role: 'user',
            content: {
              type: 'text',
              text: [
                `Use the \`ilm_cross_examine_corpora\` tool with query="${topic}".`,
                'For each tradition:',
                '1. Report its explicit verdict (`addressed`, `partial`, `unaddressed`, or `unknown`) and provenance source.',
                '2. If a tradition is `unaddressed`, state that honestly — do NOT fabricate or force a match.',
                '3. Quote only verbatim passages returned by Ilm with their canonical passageKey (e.g. `quran:2:1:255`, `nt:Matthew:5:44`, `gita:bhagavad-gita:2:47`) and clickable `url`.',
                '4. If a verse needs surrounding context to avoid cherry-picking, call `ilm_get_chapter_context` before quoting.',
                '5. Do not invent theological commentary or take a doctrinal stance; let the primary texts stand side by side.',
              ].join('\n'),
            },
          },
        ],
      };
    }

    case 'verify_scripture_claims': {
      const draft = String(args.draft_text ?? '').trim();
      if (!draft) return null;
      return {
        description: 'Verify every scripture citation and quote in the provided draft',
        messages: [
          {
            role: 'user',
            content: {
              type: 'text',
              text: [
                `1. Call \`ilm_audit_text\` with the full draft text below to extract and verify every scripture citation and attributed quote across all ${traditions} traditions in one shot.`,
                '2. For any nuanced or unextracted claim, follow up with `ilm_verify_citation` using both `citation` and `claimedQuote`.',
                '3. Return a structured audit table listing:',
                '- Claimed citation and clickable Ilm `url`',
                '- Verification verdict (`verified_exact`, `verified_paraphrase`, `mismatch`, `citation_verified_no_quote`, or `citation_not_found`)',
                '- Token overlap ratio',
                '- Exact verbatim text from Ilm (so any hallucination or misquote can be corrected immediately).',
                '',
                'Draft text:',
                draft,
              ].join('\n'),
            },
          },
        ],
      };
    }

    case 'trace_semitic_root': {
      const word = String(args.word ?? '').trim();
      if (!word) return null;
      return {
        description: `Trace published lexicon senses and Semitic cognates for "${word}"`,
        messages: [
          {
            role: 'user',
            content: {
              type: 'text',
              text: [
                `1. Call \`ilm_lookup_lexicon\` for word="${word}".`,
                '2. Present only the published dictionary senses returned (BDB, Jastrow, Klein, Strong, Wiktionary, or 1611 KJV) with explicit dictionary attribution — never invent definitions.',
                '3. If Semitic cognate root bridges are returned, call `ilm_search_passages` for the bridged root terms to show verbatim attesting passages across Arabic and Hebrew corpora.',
              ].join('\n'),
            },
          },
        ],
      };
    }

    case 'compare_shared_figure': {
      const figure = String(args.figure ?? '').trim().toLowerCase();
      if (!figure) return null;
      return {
        description: `Compare primary-source mentions of "${figure}" across traditions`,
        messages: [
          {
            role: 'user',
            content: {
              type: 'text',
              text: [
                `1. Call \`ilm_get_figure\` with slug="${figure}" and limit=5.`,
                '2. Report the original-script surface forms in each corpus, the primary-source basis citations, and any homograph exclusion notes (e.g. Joshua son of Jozadak vs. Jesus of Nazareth).',
                '3. Keep `attesting` and `polemical` mentions clearly separated.',
                '4. Optionally call `ilm_compare_passages` on 2–4 representative passages from different corpora to show verbatim alignments.',
              ].join('\n'),
            },
          },
        ],
      };
    }

    case 'weigh_claim': {
      const claim = String(args.claim ?? '').trim();
      if (!claim) return null;
      const rawTraditions = String(args.traditions ?? '').trim();
      const textsClause = rawTraditions
        ? ` and texts=[${rawTraditions
            .split(',')
            .map((t) => `"${t.trim()}"`)
            .filter((t) => t !== '""')
            .join(', ')}]`
        : '';
      return {
        description: `Weigh "${claim}" across sacred traditions`,
        messages: [
          {
            role: 'user',
            content: {
              type: 'text',
              text: [
                `1. Call \`ilm_weigh\` with input="${claim}"${textsClause}.`,
                '2. For each tradition, report its verdict and per-passage closed-set stance (`supports`, `contradicts`, `qualifies`, or `unrelated`) with explicit provenance.',
                '3. Quote only verbatim passages returned by Ilm with their canonical `passageKey` and clickable `url`.',
                '4. If a tradition is `unaddressed`, state that silence plainly rather than forcing a match.',
                '5. Call `ilm_get_chapter_context` on any pivotal verse before citing it.',
              ].join('\n'),
            },
          },
        ],
      };
    }

    default:
      return null;
  }
}
