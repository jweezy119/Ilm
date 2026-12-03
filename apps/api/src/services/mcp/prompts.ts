/**
 * Reusable Scholarly MCP Prompts (`prompts/list`, `prompts/get`)
 *
 * Each prompt guides the host LLM to use Ilm's primary-source tools with strict
 * zero-hallucination, silence-aware, and non-editorializing discipline.
 */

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
      'Cross-examine one question across all six sacred corpora (Quran, Torah, Talmud, Old Testament, New Testament, Enoch), explicitly reporting silence verdicts and quoting verbatim primary texts.',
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
        description: `Cross-examine "${topic}" across all six sacred corpora`,
        messages: [
          {
            role: 'user',
            content: {
              type: 'text',
              text: [
                `Use the \`ilm_cross_examine_corpora\` tool with query="${topic}".`,
                'For each corpus:',
                '1. Report its explicit verdict (`addressed`, `partial`, `unaddressed`, or `unknown`) and provenance source.',
                '2. If a corpus is `unaddressed`, state that honestly — do NOT fabricate or force a match.',
                '3. Quote only verbatim passages returned by Ilm with their canonical passageKey (e.g. `quran:2:1:255`, `nt:Matthew:5:44`).',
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
                'Extract every scripture citation and attributed quote from the draft text below.',
                'For each citation, call `ilm_verify_citation` with both `citation` and `claimedQuote` (when a quote is present).',
                'Return a structured audit table listing:',
                '- Claimed citation',
                '- Verification verdict (`verified_exact`, `verified_paraphrase`, `mismatch`, or `citation_not_found`)',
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

    default:
      return null;
  }
}
