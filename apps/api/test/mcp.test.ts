import { describe, expect, it } from 'vitest';
import { handleMcpRequest, MCP_PROTOCOL_VERSION, MCP_TOOLS } from '../src/services/mcp';
import { buildOpenApiSpec, LLMS_TXT } from '../src/services/openapi';

describe('MCP JSON-RPC 2.0 handler', () => {
  it('responds to initialize with protocol version and tool capability', async () => {
    const res = await handleMcpRequest({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} });
    expect(res?.jsonrpc).toBe('2.0');
    expect(res?.id).toBe(1);
    expect(res?.result).toMatchObject({
      protocolVersion: MCP_PROTOCOL_VERSION,
      capabilities: { tools: {} },
      serverInfo: { name: 'ilm-mcp' },
    });
  });

  it('responds to ping and ignores notifications', async () => {
    const ping = await handleMcpRequest({ jsonrpc: '2.0', id: 'p1', method: 'ping' });
    expect(ping).toEqual({ jsonrpc: '2.0', id: 'p1', result: {} });

    const notif = await handleMcpRequest({ jsonrpc: '2.0', method: 'notifications/initialized' });
    expect(notif).toBeNull();
  });

  it('lists all 6 grounded primary-source tools', async () => {
    const res = await handleMcpRequest({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
    const tools = (res?.result as { tools: typeof MCP_TOOLS }).tools;
    expect(tools.map((t) => t.name)).toEqual([
      'ilm_search_passages',
      'ilm_cross_examine_corpora',
      'ilm_compare_passages',
      'ilm_get_passage',
      'ilm_lookup_lexicon',
      'ilm_get_figure',
    ]);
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
        '/api/compare',
        '/api/passages/by-key/{key}',
        '/api/figures',
        '/api/lexicon',
      ])
    );
  });

  it('documents MCP, OpenAPI, and passageKey grammar in llms.txt', () => {
    expect(LLMS_TXT).toContain('/mcp');
    expect(LLMS_TXT).toContain('/openapi.json');
    expect(LLMS_TXT).toContain('quran:2:1:255');
  });
});
