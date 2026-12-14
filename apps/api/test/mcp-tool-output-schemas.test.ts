import { describe, expect, it } from 'vitest';
import { MCP_TOOLS } from '../src/services/mcp/tools';

type Schema = Record<string, unknown>;

/**
 * A deliberately small JSON-Schema subset: enough to check the shapes these
 * schemas actually describe (object/array/scalar types, properties, items,
 * enums, additionalProperties). Not a general validator.
 */
function validates(schema: Schema, value: unknown): boolean {
  const type = schema.type;
  if (type === 'object') {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
    const record = value as Record<string, unknown>;
    const props = (schema.properties ?? {}) as Record<string, Schema>;
    for (const [key, propSchema] of Object.entries(props)) {
      if (key in record && !validates(propSchema, record[key])) return false;
    }
    if (schema.additionalProperties === false) {
      for (const key of Object.keys(record)) if (!(key in props)) return false;
    }
    return true;
  }
  if (type === 'array') {
    if (!Array.isArray(value)) return false;
    const items = schema.items as Schema | undefined;
    return !items || value.every((item) => validates(items, item));
  }
  if (type === 'string') return typeof value === 'string';
  if (type === 'number') return typeof value === 'number';
  if (type === 'boolean') return typeof value === 'boolean';
  if (Array.isArray(schema.enum)) return schema.enum.includes(value);
  return true;
}

const documented = MCP_TOOLS.filter((tool) => tool.outputSchema);

describe('MCP tool output schemas', () => {
  it('documents the high-traffic read tools', () => {
    for (const name of [
      'ilm_search_passages',
      'ilm_get_passage',
      'ilm_get_chapter_context',
      'ilm_find_related_passages',
      'ilm_research',
    ]) {
      expect(MCP_TOOLS.find((tool) => tool.name === name)?.outputSchema, name).toBeDefined();
    }
  });

  it('stays permissive: nothing required, extra fields allowed', () => {
    expect(documented.length).toBeGreaterThan(0);
    for (const tool of documented) {
      const schema = tool.outputSchema!;
      expect(schema.type, tool.name).toBe('object');
      // A strict schema would reject the `{ error }` result the same tool
      // returns on bad input, and clients may validate structuredContent.
      expect(schema.required, tool.name).toBeUndefined();
      expect(schema.additionalProperties, tool.name).not.toBe(false);
    }
  });

  it('accepts both the success and error payloads of the search tool', () => {
    const schema = MCP_TOOLS.find((tool) => tool.name === 'ilm_search_passages')!.outputSchema!;

    const success = {
      query: 'mercy',
      verdict: 'addressed',
      rerankSource: 'derived',
      total: 736,
      excluded: 0,
      returned: 1,
      hasMore: true,
      nextExcludeKeys: ['quran:2:1:1'],
      results: [
        {
          passageKey: 'quran:2:1:1',
          textId: 'quran',
          reference: 'Al-Fatihah 1:1',
          url: 'https://example.test/en/passage/quran/2/1/1',
          score: 0.9,
          originalText: 'بِسْمِ ٱللَّهِ',
          translation: 'In the name of God',
        },
      ],
    };

    expect(validates(schema, success)).toBe(true);
    expect(validates(schema, { error: 'query is required' })).toBe(true);
  });

  it('accepts chapter context with and without historical data', () => {
    const schema = MCP_TOOLS.find((tool) => tool.name === 'ilm_get_chapter_context')!.outputSchema!;
    const base = {
      focalPassageKey: 'quran:2:1:255',
      url: 'https://example.test/en/passage/quran/2/1/255',
      textId: 'quran',
      book: '2',
      chapter: 1,
      window: 2,
      verses: [
        {
          passageKey: 'quran:2:1:255',
          verse: 255,
          isFocal: true,
          url: 'https://example.test/en/passage/quran/2/1/255',
          originalText: 'ٱللَّهُ لَآ إِلَٰهَ إِلَّا هُوَ',
          translation: 'Allah - there is no deity except Him.',
        },
      ],
    };

    expect(validates(schema, base)).toBe(true);
    expect(
      validates(schema, {
        ...base,
        historical: { claims: [], origin: { place: 'Mecca and Medina', source: 'test' } },
      })
    ).toBe(true);
    expect(validates(schema, { error: 'Passage not found' })).toBe(true);
  });
});
