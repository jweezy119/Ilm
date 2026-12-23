import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { CORPUS_MANIFEST } from '@ilm/shared';
import {
  buildMcpServerCard,
  compareClaimedQuote,
  handleMcpPayload,
  handleMcpRequest,
  MCP_PROMPTS,
  MCP_PROTOCOL_VERSION,
  MCP_SERVER_VERSION,
  MCP_RESOURCES,
  MCP_RESOURCE_TEMPLATES,
  MCP_TOOLS,
  normalizeQuoteText,
  passageWebUrl,
} from '../src/services/mcp';
import { buildOpenApiSpec, LLMS_FULL_TXT, LLMS_TXT } from '../src/services/openapi';

describe('MCP v2 JSON-RPC 2.0 handler', () => {
  it('responds to initialize with tools, resources, prompts capabilities and instructions', async () => {
    const res = await handleMcpRequest({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} });
    expect(res?.jsonrpc).toBe('2.0');
    expect(res?.id).toBe(1);
    expect(res?.result).toMatchObject({
      protocolVersion: MCP_PROTOCOL_VERSION,
      capabilities: {
        tools: { listChanged: false },
        resources: { subscribe: false, listChanged: false },
        prompts: { listChanged: false },
      },
      serverInfo: { name: 'ilm-mcp', version: MCP_SERVER_VERSION },
    });
    expect((res?.result as { instructions?: string }).instructions).toContain('ilm_verify_citation');
  });

  it('negotiates the protocol version: echoes a supported request, falls back for an unknown one', async () => {
    const older = await handleMcpRequest({
      jsonrpc: '2.0',
      id: 2,
      method: 'initialize',
      params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'test', version: '0' } },
    });
    expect((older?.result as { protocolVersion?: string }).protocolVersion).toBe('2025-03-26');

    const unknown = await handleMcpRequest({
      jsonrpc: '2.0',
      id: 3,
      method: 'initialize',
      params: { protocolVersion: '1999-01-01', capabilities: {}, clientInfo: { name: 'test', version: '0' } },
    });
    expect((unknown?.result as { protocolVersion?: string }).protocolVersion).toBe(MCP_PROTOCOL_VERSION);
  });

  it('responds to ping and ignores notifications', async () => {
    const ping = await handleMcpRequest({ jsonrpc: '2.0', id: 'p1', method: 'ping' });
    expect(ping).toEqual({ jsonrpc: '2.0', id: 'p1', result: {} });

    const notif = await handleMcpRequest({ jsonrpc: '2.0', method: 'notifications/initialized' });
    expect(notif).toBeNull();
  });

  it('lists all 11 grounded primary-source tools with readOnly annotations', async () => {
    const res = await handleMcpRequest({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
    const tools = (res?.result as { tools: typeof MCP_TOOLS }).tools;
    expect(tools.map((t) => t.name)).toEqual([
      'ilm_search_passages',
      'ilm_cross_examine_corpora',
      'ilm_compare_passages',
      'ilm_get_passage',
      'ilm_lookup_lexicon',
      'ilm_get_figure',
      'ilm_verify_citation',
      'ilm_audit_text',
      'ilm_get_chapter_context',
      'ilm_find_related_passages',
      'ilm_research',
      'ilm_weigh',
    ]);
    for (const tool of tools) {
      expect(tool.annotations.readOnlyHint).toBe(true);
      expect(tool.annotations.destructiveHint).toBe(false);
    }
    // The lookups are deterministic; research asks a model and can phrase the
    // same judgment differently, so it is the one non-idempotent tool.
    for (const tool of tools.filter((t) => t.name !== 'ilm_research' && t.name !== 'ilm_weigh')) {
      expect(tool.annotations.idempotentHint).toBe(true);
      expect(tool.annotations.openWorldHint).toBe(false);
    }
  });

  it('lists static ilm:// resources and URI templates', async () => {
    const listRes = await handleMcpRequest({ jsonrpc: '2.0', id: 10, method: 'resources/list' });
    const resources = (listRes?.result as { resources: typeof MCP_RESOURCES }).resources;
    expect(resources.map((r) => r.uri)).toEqual(['ilm://corpora', 'ilm://brain/stats', 'ilm://figures', 'ilm://skill']);

    const tmplRes = await handleMcpRequest({ jsonrpc: '2.0', id: 11, method: 'resources/templates/list' });
    const templates = (tmplRes?.result as { resourceTemplates: typeof MCP_RESOURCE_TEMPLATES }).resourceTemplates;
    expect(templates.map((t) => t.uriTemplate)).toEqual([
      'ilm://passage/{passageKey}',
      'ilm://figure/{slug}',
      'ilm://lexicon/{word}',
    ]);
  });

  it('lists and renders all 5 scholarly prompts', async () => {
    const listRes = await handleMcpRequest({ jsonrpc: '2.0', id: 20, method: 'prompts/list' });
    const prompts = (listRes?.result as { prompts: typeof MCP_PROMPTS }).prompts;
    expect(prompts.map((p) => p.name)).toEqual([
      'cross_examine_topic',
      'verify_scripture_claims',
      'trace_semitic_root',
      'compare_shared_figure',
      'weigh_claim',
    ]);

    const weighed = await handleMcpRequest({
      jsonrpc: '2.0',
      id: 23,
      method: 'prompts/get',
      params: { name: 'weigh_claim', arguments: { claim: 'Forgiving enemies is required', traditions: 'quran,nt' } },
    });
    const weighText = (weighed?.result as { messages: Array<{ content: { text: string } }> }).messages[0].content.text;
    expect(weighText).toContain('ilm_weigh');
    expect(weighText).toContain('"quran", "nt"');

    const rendered = await handleMcpRequest({
      jsonrpc: '2.0',
      id: 21,
      method: 'prompts/get',
      params: { name: 'cross_examine_topic', arguments: { topic: 'forgiveness of enemies' } },
    });
    const text = (rendered?.result as { messages: Array<{ content: { text: string } }> }).messages[0].content.text;
    expect(text).toContain('ilm_cross_examine_corpora');
    expect(text).toContain('unaddressed');

    const missingArg = await handleMcpRequest({
      jsonrpc: '2.0',
      id: 22,
      method: 'prompts/get',
      params: { name: 'cross_examine_topic', arguments: {} },
    });
    expect(missingArg?.error?.code).toBe(-32602);
  });

  it('supports JSON-RPC 2.0 batch arrays and omits notifications from batch responses', async () => {
    const batch = await handleMcpPayload([
      { jsonrpc: '2.0', id: 'b1', method: 'ping' },
      { jsonrpc: '2.0', method: 'notifications/initialized' },
      { jsonrpc: '2.0', id: 'b2', method: 'prompts/list' },
    ]);
    expect(Array.isArray(batch)).toBe(true);
    expect((batch as Array<{ id: string }>).map((r) => r.id)).toEqual(['b1', 'b2']);
  });

  it('returns clean JSON-RPC errors for unknown methods and unknown tools', async () => {
    const badMethod = await handleMcpRequest({ jsonrpc: '2.0', id: 3, method: 'unknown/method' });
    expect(badMethod?.error?.code).toBe(-32601);

    const badTool = await handleMcpRequest({
      jsonrpc: '2.0',
      id: 4,
      method: 'tools/call',
      params: { name: 'nonexistent_tool', arguments: {} },
    });
    expect(badTool?.error?.code).toBe(-32602);
  });

  it('rejects an exhausted Savant allowance with a structured quota error and upgrade hint', async () => {
    const res = await handleMcpRequest(
      {
        jsonrpc: '2.0',
        id: 30,
        method: 'tools/call',
        params: { name: 'ilm_research', arguments: { query: 'mercy and justice' } },
      },
      { licenseId: 'lic-test', licenseIsFree: false, savantQuota: 0 }
    );
    expect(res?.error?.code).toBe(-32002);
    expect(res?.error?.data).toMatchObject({
      code: 'SAVANT_QUOTA_EXHAUSTED',
      hint: expect.stringContaining('x402'),
    });
  });

  it('emits a valid /.well-known/mcp.json Server Card', () => {
    const card = buildMcpServerCard('https://ilm-api.fly.dev');
    expect(card.name).toBe('ilm-mcp');
    expect(card.version).toBe('2.2.0');
    expect(card.zeroProse).toBe(true);
    expect(card.transport.endpoint).toBe('https://ilm-api.fly.dev/mcp');
    expect(card.capabilities.tools).toHaveLength(12);
    expect(card.capabilities.prompts).toHaveLength(5);
    expect(card.capabilities.resources).toContain('ilm://skill');
    expect(card.description).toContain(`${CORPUS_MANIFEST.textsCount} texts`);
    expect(card.description).toContain(`${CORPUS_MANIFEST.traditionsCount} traditions`);
    expect(card.authentication.schemes).toContain('x402');
  });

  it('serves the ilm://skill markdown resource over resources/read', async () => {
    const res = await handleMcpRequest({
      jsonrpc: '2.0',
      id: 30,
      method: 'resources/read',
      params: { uri: 'ilm://skill' },
    });
    const contents = (res?.result as { contents?: Array<{ mimeType: string; text: string }> })?.contents ?? [];
    expect(contents).toHaveLength(1);
    expect(contents[0]?.mimeType).toBe('text/markdown');
    expect(contents[0]?.text).toContain('ilm_verify_citation');
    expect(contents[0]?.text).toContain(`${CORPUS_MANIFEST.traditionsCount} traditions`);
  });

  it('builds canonical clickable passage URLs and exposes excludeKeys pagination on ilm_search_passages', () => {
    expect(passageWebUrl('quran:2:1:255')).toMatch(/\/en\/passage\/quran\/2\/1\/255$/);
    expect(passageWebUrl('gita:bhagavad-gita:2:47')).toMatch(/\/en\/passage\/gita\/bhagavad-gita\/2\/47$/);

    const searchTool = MCP_TOOLS.find((t) => t.name === 'ilm_search_passages');
    const props = (searchTool?.inputSchema as { properties?: Record<string, unknown> })?.properties ?? {};
    expect(props).toHaveProperty('excludeKeys');
  });
});

describe('Anti-hallucination quote verification', () => {
  const candidates = [
    {
      name: 'Sahih International',
      text: 'Allah - there is no deity except Him, the Ever-Living, the Sustainer of all existence.',
    },
  ];

  it('verifies exact verbatim quotes despite punctuation or casing differences', () => {
    expect(normalizeQuoteText('Ever-Living, the Sustainer!')).toBe('ever living the sustainer');
    const res = compareClaimedQuote('there is no deity except Him, the Ever-Living', candidates);
    expect(res.verdict).toBe('verified_exact');
    expect(res.substringMatch).toBe(true);
  });

  it('classifies partial semantic paraphrases and flags hallucinated mismatches', () => {
    const paraphrase = compareClaimedQuote('no deity except Him ever living sustainer', candidates);
    expect(paraphrase.verdict).toBe('verified_exact');

    const mismatch = compareClaimedQuote('blessed are the peacemakers for they shall inherit the earth', candidates);
    expect(mismatch.verdict).toBe('mismatch');
    expect(mismatch.tokenOverlap).toBeLessThan(0.2);
  });
});

describe('OpenAPI 3.1 & llms.txt', () => {
  it('emits a valid OpenAPI 3.1.0 spec with X-API-Key security scheme', () => {
    const spec = buildOpenApiSpec();
    expect(spec.openapi).toBe('3.1.0');
    expect(spec.components.securitySchemes.ApiKeyAuth).toMatchObject({
      type: 'apiKey',
      in: 'header',
      name: 'X-API-Key',
    });
    expect(Object.keys(spec.paths)).toEqual(
      expect.arrayContaining([
        '/api/search',
        '/api/cross-examine',
        '/api/weigh',
        '/api/compare',
        '/api/passages/by-key/{key}',
        '/api/figures',
        '/api/lexicon',
      ])
    );
    expect(spec.info.description).toContain(`${CORPUS_MANIFEST.textsCount} texts and ${CORPUS_MANIFEST.traditionsCount} traditions`);
  });

  it('documents MCP v2, Server Card, OpenAPI, 11 texts / 6 traditions, and llms-full.txt', () => {
    expect(LLMS_TXT).toContain('/mcp');
    expect(LLMS_TXT).toContain('/.well-known/mcp.json');
    expect(LLMS_TXT).toContain('/llms-full.txt');
    expect(LLMS_TXT).toContain('ilm_verify_citation');
    expect(LLMS_TXT).toContain('/openapi.json');
    expect(LLMS_TXT).toContain(`${CORPUS_MANIFEST.textsCount} texts in ${CORPUS_MANIFEST.traditionsCount} sacred traditions`);
    expect(LLMS_TXT).toContain('quran:2:1:255');
    expect(LLMS_TXT).toContain('gita:bhagavad-gita:2:47');

    expect(LLMS_FULL_TXT).toContain('claude mcp add --transport http ilm');
    expect(LLMS_FULL_TXT).toContain('excludeKeys');
    expect(LLMS_FULL_TXT).toContain('ilm_weigh');
    expect(LLMS_FULL_TXT).toContain('ilm_research');
  });

  it('keeps server.json, glama.json, packages/ilm-mcp/package.json, and Server Card in sync', () => {
    const repoRoot = path.resolve(__dirname, '../../..');
    const serverManifest = JSON.parse(fs.readFileSync(path.join(repoRoot, 'server.json'), 'utf8'));
    const glamaManifest = JSON.parse(fs.readFileSync(path.join(repoRoot, 'glama.json'), 'utf8'));
    const npmPkg = JSON.parse(fs.readFileSync(path.join(repoRoot, 'packages/ilm-mcp/package.json'), 'utf8'));
    const card = buildMcpServerCard('https://ilm-api.fly.dev');

    expect(serverManifest.name).toBe('io.github.jweezy119/ilm');
    expect(npmPkg.mcpName).toBe(serverManifest.name);
    expect(serverManifest.version).toBe(card.version);
    expect(npmPkg.version).toBe(card.version);
    expect(serverManifest.remotes[0]?.url).toBe(card.transport.endpoint);
    expect(serverManifest.repository?.url).toBe(card.repository);
    expect(glamaManifest.maintainers).toContain('jweezy119');
  });
});
