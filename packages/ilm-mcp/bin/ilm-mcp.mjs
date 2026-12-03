#!/usr/bin/env node
/**
 * ilm-mcp — Zero-dependency stdio ↔ Streamable HTTP bridge for Ilm MCP Server v2.
 *
 * Lets stdio-only MCP clients (Claude Desktop, Cursor, Windsurf, Cline, etc.)
 * connect to Ilm's hosted Streamable HTTP MCP server with a single `npx ilm-mcp`
 * command and zero native dependencies.
 *
 * Environment variables:
 *   ILM_MCP_URL  — Remote MCP endpoint (default: https://ilm-api.fly.dev/mcp)
 *   ILM_API_KEY  — Optional Developer/Institutional API key (X-API-Key header)
 */

import readline from 'node:readline';

const ENDPOINT = (process.env.ILM_MCP_URL || 'https://ilm-api.fly.dev/mcp').trim();
const API_KEY = (process.env.ILM_API_KEY || '').trim();

async function forwardMessage(rawLine) {
  const trimmed = rawLine.trim();
  if (!trimmed) return;

  let parsed;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    process.stdout.write(
      `${JSON.stringify({
        jsonrpc: '2.0',
        id: null,
        error: { code: -32700, message: 'Parse error: invalid JSON on stdin' },
      })}\n`
    );
    return;
  }

  const headers = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
    'User-Agent': 'ilm-mcp-stdio/2.0.0',
  };
  if (API_KEY) {
    headers['X-API-Key'] = API_KEY;
  }

  try {
    const res = await fetch(ENDPOINT, {
      method: 'POST',
      headers,
      body: JSON.stringify(parsed),
    });

    if (res.status === 202 || res.status === 204) {
      return;
    }

    const text = await res.text();
    if (!res.ok) {
      const id = parsed && typeof parsed === 'object' && 'id' in parsed ? parsed.id : null;
      process.stdout.write(
        `${JSON.stringify({
          jsonrpc: '2.0',
          id,
          error: { code: -32000, message: `Upstream HTTP ${res.status}`, data: text.slice(0, 400) },
        })}\n`
      );
      return;
    }

    if (text.trim()) {
      process.stdout.write(`${text.trim()}\n`);
    }
  } catch (err) {
    const id = parsed && typeof parsed === 'object' && 'id' in parsed ? parsed.id : null;
    process.stdout.write(
      `${JSON.stringify({
        jsonrpc: '2.0',
        id,
        error: {
          code: -32001,
          message: `Failed to reach ${ENDPOINT}: ${err instanceof Error ? err.message : String(err)}`,
        },
      })}\n`
    );
  }
}

const rl = readline.createInterface({
  input: process.stdin,
  crlfDelay: Infinity,
});

rl.on('line', (line) => {
  void forwardMessage(line);
});
