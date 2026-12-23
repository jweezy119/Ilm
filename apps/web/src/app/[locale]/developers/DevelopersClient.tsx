'use client';

import { useState } from 'react';
import { Link } from '@/i18n/navigation';
import {
  CheckCircle2,
  Code2,
  KeyRound,
  AlertTriangle,
  Bot,
  ExternalLink,
  Copy,
  Check,
  Play,
  Sparkles,
} from 'lucide-react';
import { CORPUS_MANIFEST } from '@ilm/shared';
import type { LicenseInfo } from '@ilm/shared';
import { Page, PageHeader } from '@/components/Shell';
import { api, ApiError } from '@/lib/api';

const passages = CORPUS_MANIFEST.passagesCount.toLocaleString('en-US');
const traditions = CORPUS_MANIFEST.traditionsCount;
const texts = CORPUS_MANIFEST.textsCount;

const BASE = 'https://ilm-api.fly.dev';
const MCP_URL = `${BASE}/mcp`;

const CURSOR_DEEPLINK = `cursor://anysphere.cursor-deeplink/mcp/install?name=ilm&config=${encodeURIComponent(
  btoa(JSON.stringify({ url: MCP_URL }))
)}`;

const VSCODE_DEEPLINK = `vscode:mcp/install?${encodeURIComponent(
  JSON.stringify({ name: 'ilm', type: 'http', url: MCP_URL })
)}`;

type ClientTabId = 'claude-code' | 'cursor' | 'vscode' | 'codex' | 'claude' | 'chatgpt';

interface ClientGuide {
  id: ClientTabId;
  label: string;
  note: string;
  snippet: string;
  installHref?: string;
  installLabel?: string;
}

const CLIENT_GUIDES: ClientGuide[] = [
  {
    id: 'claude-code',
    label: 'Claude Code',
    note: 'One command in your terminal — zero account or API key required for all 10 read-only tools (600 req/min).',
    snippet: `claude mcp add --transport http ilm ${MCP_URL}`,
  },
  {
    id: 'cursor',
    label: 'Cursor',
    note: 'Install with one click or drop this into .cursor/mcp.json in your workspace.',
    installHref: CURSOR_DEEPLINK,
    installLabel: 'Add to Cursor',
    snippet: `{
  "mcpServers": {
    "ilm": {
      "url": "${MCP_URL}"
    }
  }
}`,
  },
  {
    id: 'vscode',
    label: 'VS Code',
    note: 'Install with one click or add to .vscode/mcp.json for GitHub Copilot Agent Mode.',
    installHref: VSCODE_DEEPLINK,
    installLabel: 'Install in VS Code',
    snippet: `{
  "servers": {
    "ilm": {
      "type": "http",
      "url": "${MCP_URL}"
    }
  }
}`,
  },
  {
    id: 'codex',
    label: 'Codex CLI',
    note: 'Register Ilm directly with OpenAI Codex CLI using Streamable HTTP.',
    snippet: `codex mcp add ilm --url ${MCP_URL}`,
  },
  {
    id: 'claude',
    label: 'Claude',
    note: 'Paste the Remote MCP URL in Claude Settings › Connectors, or use the zero-dependency stdio bridge in Claude Desktop.',
    snippet: `{
  "mcpServers": {
    "ilm": {
      "command": "npx",
      "args": ["-y", "ilm-mcp"]
    }
  }
}`,
  },
  {
    id: 'chatgpt',
    label: 'ChatGPT / Agents',
    note: 'Connect via Streamable HTTP MCP or import /openapi.json directly into a Custom GPT or OpenAI Agents SDK.',
    snippet: `MCP Server URL: ${MCP_URL}
Server Card:    ${BASE}/.well-known/mcp.json
OpenAPI 3.1:    ${BASE}/openapi.json`,
  },
];

interface PlaygroundPreset {
  id: string;
  label: string;
  tool: string;
  args: Record<string, unknown>;
}

const PLAYGROUND_PRESETS: PlaygroundPreset[] = [
  {
    id: 'audit',
    label: 'Audit a full text',
    tool: 'ilm_audit_text',
    args: {
      text: 'Compare John 3:16-17 ("For God so loved the world") with Quran 2:255 ("Allah - there is no deity except Him, the Ever-Living") and سورة الفاتحة 1:1.',
    },
  },
  {
    id: 'verify',
    label: 'Verify a citation',
    tool: 'ilm_verify_citation',
    args: {
      citation: 'Quran 2:255',
      claimedQuote: 'Allah! There is no deity except Him, the Ever-Living',
    },
  },
  {
    id: 'cross-examine',
    label: `Cross-examine ${traditions} traditions`,
    tool: 'ilm_cross_examine_corpora',
    args: { query: 'forgiveness of enemies' },
  },
  {
    id: 'lexicon',
    label: 'Lexicon + Semitic cognates',
    tool: 'ilm_lookup_lexicon',
    args: { word: 'سلام' },
  },
];

const EXAMPLE_PROMPTS = [
  `Cross-examine all ${traditions} traditions in Ilm on forgiveness of enemies. Report any silent traditions honestly and include canonical passage keys and links.`,
  'Verify whether Quran 2:255 and John 3:16 match their commonly quoted wording using ilm_verify_citation, and check ±2 verses of context around each.',
  'Look up the Arabic word سلام and Hebrew שלום in Ilm’s lexicon, then compare passages on peace across Quran, Torah, Bhagavad Gita, and Tao Te Ching.',
];

const EXAMPLES = [
  {
    title: 'One-shot scripture citation audit (supports ranges, Arabic & Hebrew)',
    curl: `curl -s -X POST "${BASE}/api/audit" \\\n  -H "Content-Type: application/json" \\\n  -d '{"text":"In Quran 2:255 and John 3:16-17, compare mercy across traditions."}'`,
  },
  {
    title: `Cross-Examine all ${traditions} traditions (with silence verdicts)`,
    curl: `curl -s "${BASE}/api/cross-examine?q=forgiveness+of+enemies" \\\n  -H "X-API-Key: ilm_dev_your_key"`,
  },
  {
    title: 'Compare passages side by side (single batched pass)',
    curl: `curl -s -X POST "${BASE}/api/compare" \\\n  -H "Content-Type: application/json" \\\n  -H "X-API-Key: ilm_dev_your_key" \\\n  -d '{"passageKeys":["torah:Genesis:1:3","nt:John:1:4","quran:24:1:35","gita:bhagavad-gita:2:47"]}'`,
  },
  {
    title: 'Multi-script + English lexicon lookup (with Semitic cognates)',
    curl: `curl -s "${BASE}/api/lexicon?word=%D8%B3%D9%84%D8%A7%D9%85" \\\n  -H "X-API-Key: ilm_dev_your_key"`,
  },
  {
    title: 'List all 11 shared figures across traditions',
    curl: `curl -s "${BASE}/api/figures" \\\n  -H "X-API-Key: ilm_dev_your_key"`,
  },
  {
    title: 'Weigh a claim against chosen traditions',
    curl: `curl -s -X POST "${BASE}/api/weigh" \\\n  -H "Content-Type: application/json" \\\n  -H "X-API-Key: ilm_dev_your_key" \\\n  -d '{"input":"Forgiving others is required","texts":["nt","quran","dhammapada"],"limit":2}'`,
  },
];

interface PlaygroundResult {
  presetId: string;
  tool: string;
  tookMs: number;
  payload: string;
  error?: string;
}

async function executePlaygroundPreset(preset: PlaygroundPreset): Promise<PlaygroundResult> {
  const started = performance.now();
  try {
    const res = await fetch('/mcp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: preset.tool, arguments: preset.args },
      }),
    });
    const tookMs = Math.round(performance.now() - started);
    const json = (await res.json()) as {
      result?: { structuredContent?: unknown; content?: Array<{ text?: string }> };
      error?: { message?: string };
    };
    if (!res.ok || json.error) {
      return {
        presetId: preset.id,
        tool: preset.tool,
        tookMs,
        payload: JSON.stringify(json, null, 2),
        error: json.error?.message ?? `HTTP ${res.status}`,
      };
    }
    const structured = json.result?.structuredContent ?? json.result;
    return {
      presetId: preset.id,
      tool: preset.tool,
      tookMs,
      payload: JSON.stringify(structured, null, 2),
    };
  } catch (caught) {
    return {
      presetId: preset.id,
      tool: preset.tool,
      tookMs: Math.round(performance.now() - started),
      payload: '',
      error: caught instanceof Error ? caught.message : 'Request failed',
    };
  }
}

export function DevelopersClient() {
  const [activeTab, setActiveTab] = useState<ClientTabId>('claude-code');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [playgroundLoading, setPlaygroundLoading] = useState<string | null>(null);
  const [playgroundResult, setPlaygroundResult] = useState<PlaygroundResult | null>(null);
  const [testKey, setTestKey] = useState('');
  const [checking, setChecking] = useState(false);
  const [status, setStatus] = useState<{ license: LicenseInfo | null; error?: string } | null>(null);

  const activeGuide = CLIENT_GUIDES.find((g) => g.id === activeTab) ?? CLIENT_GUIDES[0];

  const copyText = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => {
        setCopiedId((current) => (current === id ? null : current));
      }, 1800);
    } catch {
      // Clipboard unavailable in restricted contexts.
    }
  };

  const runPlayground = async (preset: PlaygroundPreset) => {
    setPlaygroundLoading(preset.id);
    const result = await executePlaygroundPreset(preset);
    setPlaygroundResult(result);
    setPlaygroundLoading(null);
  };

  const checkKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!testKey.trim()) return;
    setChecking(true);
    setStatus(null);
    try {
      const res = await api.licenseMe(testKey.trim());
      setStatus({ license: res.license, ...(res.license ? {} : { error: 'Key not recognized or inactive.' }) });
    } catch (caught) {
      setStatus({ license: null, error: caught instanceof ApiError ? caught.message : 'Check failed.' });
    } finally {
      setChecking(false);
    }
  };

  return (
    <Page wide>
      <PageHeader
        title="Ilm Developer & MCP Platform"
        description={`Zero-login Streamable HTTP MCP server (12 tools) and structured JSON API across ${passages} passages in ${texts} texts and ${traditions} traditions — with one-shot citation auditing, anti-hallucination verification, corpus silence verdicts, clickable source links, and explicit provenance.`}
        action={
          <div className="flex items-center gap-2">
            <Link href="/verify" className="btn btn-secondary">
              Try Citation Auditor
            </Link>
            <Link href="/pricing" className="btn btn-primary">
              API Key · $29/mo
            </Link>
            <Link href="/pricing" className="btn btn-secondary">
              Free key · 500/mo
            </Link>
          </div>
        }
      />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="space-y-4">
          {/* Connect Your AI App */}
          <section className="rounded-2xl border-2 border-accent/40 bg-panel/40 p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-base font-semibold">
                <Bot className="h-4 w-4 text-accent" aria-hidden />
                Connect Any AI App (Zero Login · 600 req/min Free)
              </h2>
              <div className="flex flex-wrap items-center gap-3 text-xs">
                <a href="/llms.txt" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-accent hover:underline">
                  llms.txt <ExternalLink className="h-3 w-3" aria-hidden />
                </a>
                <a href="/llms-full.txt" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-accent hover:underline">
                  llms-full.txt <ExternalLink className="h-3 w-3" aria-hidden />
                </a>
                <a href="/openapi.json" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-accent hover:underline">
                  openapi.json <ExternalLink className="h-3 w-3" aria-hidden />
                </a>
                <a href="/.well-known/mcp.json" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-accent hover:underline">
                  mcp.json <ExternalLink className="h-3 w-3" aria-hidden />
                </a>
              </div>
            </div>

            <p className="mt-1.5 text-xs leading-relaxed text-fg-muted">
              No account or OAuth dance required. Point Claude Code, Cursor, VS Code, Codex, Claude, or ChatGPT at{' '}
              <code className="font-mono">{MCP_URL}</code> for 12 read-only annotated tools (10 free anonymous + 2 metered) across all {traditions} traditions — returning both{' '}
              <code className="font-mono">structuredContent</code> and clickable Ilm passage URLs, plus{' '}
              <code className="font-mono">ilm://</code> Resources and 5 scholarly Prompts.
            </p>

            {/* Client Tabs */}
            <div role="tablist" aria-label="AI client setup guides" className="mt-4 flex flex-wrap gap-1.5">
              {CLIENT_GUIDES.map((guide) => {
                const selected = guide.id === activeGuide.id;
                return (
                  <button
                    key={guide.id}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    onClick={() => setActiveTab(guide.id)}
                    className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                      selected
                        ? 'bg-accent text-accent-fg'
                        : 'border border-line bg-bg text-fg-muted hover:text-fg'
                    }`}
                  >
                    {guide.label}
                  </button>
                );
              })}
            </div>

            <div role="tabpanel" className="mt-3 rounded-xl border border-line bg-bg p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-fg-muted">{activeGuide.note}</p>
                <div className="flex items-center gap-2">
                  {activeGuide.installHref ? (
                    <a
                      href={activeGuide.installHref}
                      className="btn btn-primary h-7 px-2.5 text-xs"
                    >
                      {activeGuide.installLabel}
                    </a>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => void copyText(`tab-${activeGuide.id}`, activeGuide.snippet)}
                    className="btn btn-secondary h-7 gap-1 px-2.5 text-xs"
                  >
                    {copiedId === `tab-${activeGuide.id}` ? (
                      <>
                        <Check className="h-3.5 w-3.5" aria-hidden /> Copied
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" aria-hidden /> Copy
                      </>
                    )}
                  </button>
                </div>
              </div>
              <pre className="mt-2.5 overflow-x-auto rounded-lg bg-panel p-3 font-mono text-xs leading-relaxed text-fg">
                <code>{activeGuide.snippet}</code>
              </pre>
            </div>
          </section>

          {/* Live MCP Playground */}
          <section className="rounded-2xl border border-line bg-bg p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-sm font-semibold">
                <Play className="h-4 w-4 text-accent" aria-hidden />
                Try Live MCP Tools (No Install Required)
              </h2>
              <span className="font-mono text-[11px] text-fg-faint">POST /mcp · JSON-RPC 2.0</span>
            </div>
            <p className="mt-1 text-xs text-fg-muted">
              Run a real MCP <code className="font-mono">tools/call</code> request against Ilm right now and inspect the zero-prose structured response.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              {PLAYGROUND_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  disabled={playgroundLoading !== null}
                  onClick={() => void runPlayground(preset)}
                  className="btn btn-secondary h-8 gap-1.5 px-3 text-xs"
                >
                  <Play className="h-3 w-3" aria-hidden />
                  {playgroundLoading === preset.id ? 'Running…' : preset.label}
                </button>
              ))}
            </div>
            {playgroundResult ? (
              <div className="mt-3 rounded-xl border border-line bg-panel p-3">
                <div className="mb-2 flex items-center justify-between text-[11px] text-fg-faint">
                  <span className="font-mono">
                    {playgroundResult.tool} · {playgroundResult.tookMs} ms
                  </span>
                  {playgroundResult.error ? (
                    <span className="text-red-600 dark:text-red-400">{playgroundResult.error}</span>
                  ) : (
                    <span className="text-emerald-700 dark:text-emerald-300">200 OK</span>
                  )}
                </div>
                <pre className="max-h-72 overflow-auto font-mono text-[11px] leading-relaxed text-fg">
                  <code>{playgroundResult.payload}</code>
                </pre>
              </div>
            ) : null}
          </section>

          {/* Example Prompts */}
          <section className="rounded-2xl border border-line bg-bg p-5">
            <h2 className="flex items-center gap-2 text-sm font-semibold">
              <Sparkles className="h-4 w-4 text-accent" aria-hidden />
              Example Prompts to Paste Into Claude, Cursor or ChatGPT
            </h2>
            <ul className="mt-3 space-y-2">
              {EXAMPLE_PROMPTS.map((prompt, index) => (
                <li
                  key={prompt}
                  className="flex items-start justify-between gap-3 rounded-xl border border-line bg-panel/40 p-3 text-xs text-fg-muted"
                >
                  <span>&ldquo;{prompt}&rdquo;</span>
                  <button
                    type="button"
                    onClick={() => void copyText(`prompt-${index}`, prompt)}
                    className="btn btn-secondary h-7 shrink-0 gap-1 px-2 text-[11px]"
                    aria-label="Copy example prompt"
                  >
                    {copiedId === `prompt-${index}` ? (
                      <Check className="h-3 w-3" aria-hidden />
                    ) : (
                      <Copy className="h-3 w-3" aria-hidden />
                    )}
                  </button>
                </li>
              ))}
            </ul>
          </section>

          {/* REST Examples */}
          {EXAMPLES.map((ex) => (
            <section key={ex.title} className="rounded-2xl border border-line bg-bg p-4">
              <div className="mb-2 flex items-center justify-between gap-2">
                <h2 className="flex items-center gap-2 text-sm font-semibold">
                  <Code2 className="h-4 w-4 text-accent" aria-hidden />
                  {ex.title}
                </h2>
                <button
                  type="button"
                  onClick={() => void copyText(`curl-${ex.title}`, ex.curl)}
                  className="btn btn-secondary h-7 gap-1 px-2 text-[11px]"
                >
                  {copiedId === `curl-${ex.title}` ? (
                    <>
                      <Check className="h-3 w-3" aria-hidden /> Copied
                    </>
                  ) : (
                    <>
                      <Copy className="h-3 w-3" aria-hidden /> Copy
                    </>
                  )}
                </button>
              </div>
              <pre className="overflow-x-auto rounded-xl bg-panel p-3.5 font-mono text-xs leading-relaxed text-fg">
                <code>{ex.curl}</code>
              </pre>
            </section>
          ))}
        </div>

        <aside className="space-y-4">
          <section className="rounded-2xl border border-line bg-panel/40 p-5">
            <h2 className="flex items-center gap-2 text-sm font-semibold">
              <KeyRound className="h-4 w-4 text-accent" aria-hidden />
              Test your API key
            </h2>
            <p className="mt-1 text-xs text-fg-muted">
              Send <code className="font-mono">X-API-Key</code> or{' '}
              <code className="font-mono">Authorization: Bearer ilm_…</code> on any request.
            </p>
            <p className="mt-1 text-[11px] text-fg-faint">
              New? Get a free key (500 calls/month) on{' '}
              <Link href="/pricing" className="text-accent hover:underline">
                pricing
              </Link>
              . Already subscribed?{' '}
              <Link href="/pricing" className="text-accent hover:underline">
                Claim your key
              </Link>
              .
            </p>
            <form onSubmit={(e) => void checkKey(e)} className="mt-3 space-y-2">
              <input
                type="text"
                value={testKey}
                onChange={(e) => setTestKey(e.target.value)}
                placeholder="ilm_dev_…"
                className="h-9 w-full rounded-lg border border-line bg-bg px-3 font-mono text-xs outline-none focus:border-accent"
              />
              <button type="submit" disabled={checking || !testKey.trim()} className="btn btn-secondary w-full justify-center">
                {checking ? 'Checking…' : 'Verify Key'}
              </button>
            </form>

            {status?.license ? (
              <div className="mt-3 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-900 dark:text-emerald-200">
                <p className="flex items-center gap-1.5 font-semibold">
                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden />
                  {status.license.tier.toUpperCase()} · {status.license.status}
                </p>
                <p className="mt-1 font-mono">
                  Limit: {status.license.rateLimitPerMin}/min · MCP:{' '}
                  {status.license.monthlyQuota > 0
                    ? `${status.license.monthlyUsage ?? 0}/${status.license.monthlyQuota.toLocaleString()}/mo`
                    : `${status.license.dailyQuota.toLocaleString()}/day`}{' '}
                  · Used: {status.license.requestsUsed.toLocaleString()}
                  {status.license.isFree ? ' · free' : ''}
                </p>
              </div>
            ) : status?.error ? (
              <p className="mt-3 flex items-center gap-1.5 text-xs text-red-700 dark:text-red-300">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden />
                {status.error}
              </p>
            ) : null}
          </section>

          <section className="rounded-2xl border border-line bg-bg p-5 text-xs leading-relaxed text-fg-muted">
            <h3 className="mb-2 text-sm font-semibold text-fg">Why Ilm MCP</h3>
            <ul className="space-y-1.5">
              <li>• <strong>{traditions} sacred traditions</strong> across {texts} texts ({passages} passages) — not locked to one corpus or language.</li>
              <li>• <strong>12 grounded tools</strong> including anti-hallucination citation verification (<code className="font-mono">ilm_verify_citation</code>) and statement weighing (<code className="font-mono">ilm_weigh</code>).</li>
              <li>• <strong>Zero login to start</strong> — 600 req/min free anonymous tier, no OAuth browser wall. A free key adds 500 read-only calls + 3 Savant deep-reads/month.</li>
              <li>• <strong>Honest silence</strong> — corpus-level verdicts report <code className="font-mono">unaddressed</code> instead of forcing weak matches.</li>
              <li>• <strong>Agent-native x402</strong> — autonomous agents without a key, or on a free key, can pay per call for <code className="font-mono">ilm_weigh</code> and <code className="font-mono">ilm_research</code>.</li>
            </ul>
          </section>

          <section className="rounded-2xl border border-line bg-bg p-5 text-xs leading-relaxed text-fg-muted">
            <h3 className="mb-2 text-sm font-semibold text-fg">Rate Limits &amp; Provenance</h3>
            <ul className="space-y-1.5">
              <li>• Free anonymous: 600 req/min (shared IP)</li>
              <li>• Free key: 500 read-only + 3 Savant deep-reads/month, 600 req/min</li>
              <li>• Developer API ($29/mo): 1,200 req/min, 100,000 read-only + 50 Savant deep-reads/month</li>
              <li>• Institutional: 2,400 req/min</li>
              <li>• MCP calls per key are capped per day and per UTC month (<code className="font-mono">dailyQuota</code>/<code className="font-mono">monthlyQuota</code>); over-quota calls return 429.</li>
              <li>• Every response carries explicit <code className="font-mono">source</code> provenance (<code className="font-mono">jev</code>, <code className="font-mono">laya</code>, <code className="font-mono">local</code>, or <code className="font-mono">derived</code>).</li>
            </ul>
          </section>
        </aside>
      </div>
    </Page>
  );
}
