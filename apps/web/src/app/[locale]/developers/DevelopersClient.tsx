'use client';

import { useState } from 'react';
import { Link } from '@/i18n/navigation';
import { CheckCircle2, Code2, KeyRound, AlertTriangle, Bot, ExternalLink } from 'lucide-react';
import type { LicenseInfo } from '@ilm/shared';
import { Page, PageHeader } from '@/components/Shell';
import { api, ApiError } from '@/lib/api';

const BASE = 'https://ilm-api.fly.dev';

const EXAMPLES = [
  {
    title: 'Cross-Examine all 6 corpora (with silence verdicts)',
    curl: `curl -s "${BASE}/api/cross-examine?q=forgiveness+of+enemies" \\\n  -H "X-API-Key: ilm_dev_your_key"`,
  },
  {
    title: 'Compare passages side by side (single batched pass)',
    curl: `curl -s -X POST "${BASE}/api/compare" \\\n  -H "Content-Type: application/json" \\\n  -H "X-API-Key: ilm_dev_your_key" \\\n  -d '{"passageKeys":["torah:Genesis:1:3","nt:John:1:4","quran:24:1:35"]}'`,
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
    curl: `curl -s -X POST "${BASE}/api/weigh" \\\n  -H "Content-Type: application/json" \\\n  -H "X-API-Key: ilm_dev_your_key" \\\n  -d '{"input":"Forgiving others is required","texts":["nt","quran"],"limit":2}'`,
  },
];

export function DevelopersClient() {
  const [testKey, setTestKey] = useState('');
  const [checking, setChecking] = useState(false);
  const [status, setStatus] = useState<{ license: LicenseInfo | null; error?: string } | null>(null);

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
        title="Ilm Developer & Research API"
        description="Structured JSON endpoints across 46,464 sacred passages, published lexicons, shared figures, and calibrated System-1 scoring — always wrapped in { success, data } with explicit provenance."
        action={
          <Link href="/pricing" className="btn btn-primary">
            Get API Key ($29/mo)
          </Link>
        }
      />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="space-y-4">
          <section className="rounded-2xl border-2 border-accent/40 bg-panel/40 p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-base font-semibold">
                <Bot className="h-4 w-4 text-accent" aria-hidden />
                AI Agents &amp; Hosted MCP Server
              </h2>
              <div className="flex items-center gap-3 text-xs">
                <a href="/llms.txt" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-accent hover:underline">
                  llms.txt <ExternalLink className="h-3 w-3" aria-hidden />
                </a>
                <a href="/openapi.json" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-accent hover:underline">
                  openapi.json <ExternalLink className="h-3 w-3" aria-hidden />
                </a>
              </div>
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-fg-muted">
              Connect Claude, Cursor, Windsurf, OpenAI Agents, or any MCP client directly to Ilm&rsquo;s Streamable HTTP MCP v2 server (<code className="font-mono">/.well-known/mcp.json</code>) for grounded, zero-hallucination citations across 9 traditions. Exposes 11 read-only annotated tools:{' '}
              <code className="font-mono">ilm_search_passages</code>,{' '}
              <code className="font-mono">ilm_cross_examine_corpora</code>,{' '}
              <code className="font-mono">ilm_compare_passages</code>,{' '}
              <code className="font-mono">ilm_get_passage</code>,{' '}
              <code className="font-mono">ilm_lookup_lexicon</code>,{' '}
              <code className="font-mono">ilm_get_figure</code>,{' '}
              <code className="font-mono">ilm_verify_citation</code> (anti-hallucination fact-checker),{' '}
              <code className="font-mono">ilm_get_chapter_context</code> (±N verse window), and{' '}
              <code className="font-mono">ilm_find_related_passages</code>,{' '}
              <code className="font-mono">ilm_research</code> (long-context verdict + evidence keys), and{' '}
              <code className="font-mono">ilm_weigh</code> (per-passage stance and strength) — plus{' '}
              <code className="font-mono">ilm://</code> Resources and 4 scholarly Prompts.
            </p>
            <pre className="mt-3 overflow-x-auto rounded-xl bg-bg p-3.5 font-mono text-xs leading-relaxed text-fg">
              <code>{`{
  "mcpServers": {
    "ilm": {
      "url": "https://ilm-api.fly.dev/mcp",
      "headers": {
        "X-API-Key": "ilm_dev_your_key"
      }
    }
  }
}`}</code>
            </pre>
          </section>

          {EXAMPLES.map((ex) => (
            <section key={ex.title} className="rounded-2xl border border-line bg-bg p-4">
              <h2 className="mb-2 flex items-center gap-2 text-sm font-semibold">
                <Code2 className="h-4 w-4 text-accent" aria-hidden />
                {ex.title}
              </h2>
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
              Already subscribed?{' '}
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
                  Limit: {status.license.rateLimitPerMin}/min · MCP: {status.license.dailyQuota.toLocaleString()}/day · Used: {status.license.requestsUsed.toLocaleString()}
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
            <h3 className="mb-2 text-sm font-semibold text-fg">Rate Limits &amp; Provenance</h3>
            <ul className="space-y-1.5">
              <li>• Free anonymous: 600 req/min (shared IP)</li>
              <li>• Developer API ($29/mo): 1,200 req/min</li>
              <li>• Institutional: 2,400 req/min</li>
              <li>• MCP calls per key are capped per day (<code className="font-mono">dailyQuota</code>); over-quota calls return 429.</li>
              <li>• Anonymous agents can pay per call for the expensive tools via x402 when enabled.</li>
              <li>• Every response carries explicit <code className="font-mono">source</code> provenance (<code className="font-mono">jev</code>, <code className="font-mono">laya</code>, <code className="font-mono">local</code>, or <code className="font-mono">derived</code>).</li>
            </ul>
          </section>
        </aside>
      </div>
    </Page>
  );
}
