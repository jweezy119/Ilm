'use client';

import { useEffect, useState } from 'react';
import { Link } from '@/i18n/navigation';
import { Check, ExternalLink, KeyRound, ShieldCheck, Sparkles, BookOpen, Code2, Building2 } from 'lucide-react';
import type { LicenseInfo } from '@ilm/shared';
import { Page, PageHeader } from '@/components/Shell';
import { api, ApiError } from '@/lib/api';
import { scholarUrl, apiTierUrl, studyPackUrl } from '@/lib/support';
import { ClaimKeyForm } from '@/components/ClaimKeyForm';

export function PricingClient() {
  const [activeLicense, setActiveLicense] = useState<LicenseInfo | null>(null);
  const [keyInput, setKeyInput] = useState('');
  const [activating, setActivating] = useState(false);
  const [message, setMessage] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [justPurchased, setJustPurchased] = useState(false);

  const scholarCheckout = scholarUrl();
  const apiCheckout = apiTierUrl();
  const packCheckout = studyPackUrl();

  // Square redirects here with ?purchased=1 after checkout. Read it after
  // mount so the page stays statically renderable.
  useEffect(() => {
    setJustPurchased(new URLSearchParams(window.location.search).get('purchased') === '1');
  }, []);

  useEffect(() => {
    let cancelled = false;
    api
      .licenseMe()
      .then((res) => {
        if (!cancelled) setActiveLicense(res.license);
      })
      .catch(() => {
        // Ignore on first load
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleActivate = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = keyInput.trim();
    if (!trimmed) return;
    setActivating(true);
    setMessage(null);
    try {
      const res = await api.activateLicense(trimmed);
      setActiveLicense(res.license);
      setKeyInput('');
      setMessage({
        kind: 'ok',
        text: `Activated ${res.license.tier} license (${res.license.keyPrefix}…). Your Library, Collections, and Journeys are now synced to this device.`,
      });
    } catch (caught) {
      setMessage({
        kind: 'err',
        text: caught instanceof ApiError ? caught.message : 'Could not activate license key.',
      });
    } finally {
      setActivating(false);
    }
  };

  return (
    <Page wide>
      <PageHeader
        title="Ilm Scholar, API & Study Packs"
        description="Reading, search, comparison, and lexicons stay free forever — with zero ads and zero generated prose. Paid tiers fund independent hosting and unlock cross-device sync, academic exports, and high-rate API access."
      />

      {justPurchased ? (
        <div className="mb-6 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-900 dark:text-emerald-200">
          Payment received. Your API key is issued manually after checkout and sent to the email on the
          Square receipt. If it has not arrived, reply to that receipt or contact{' '}
          <a href="mailto:jay@pabandi.com" className="underline underline-offset-4">jay@pabandi.com</a>.
        </div>
      ) : null}

      {activeLicense ? (
        <div className="mb-8 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-900 dark:text-emerald-200">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden />
            <span>
              Active <strong className="capitalize">{activeLicense.tier}</strong> license (
              <code className="font-mono text-xs">{activeLicense.keyPrefix}…</code>) ·{' '}
              {activeLicense.rateLimitPerMin.toLocaleString()} req/min · {activeLicense.dailyQuota.toLocaleString()} MCP calls/day · Workspace synced
            </span>
          </div>
          <Link href="/library" className="text-xs font-medium underline underline-offset-4">
            Open synced Library →
          </Link>
        </div>
      ) : null}

      {/* Main 3 Tiers */}
      <div className="grid gap-5 lg:grid-cols-3">
        {/* Free */}
        <section className="flex flex-col justify-between rounded-2xl border border-line bg-bg p-6">
          <div>
            <div className="flex items-center gap-2 text-xs font-medium uppercase tracking-wider text-fg-faint">
              <BookOpen className="h-4 w-4" aria-hidden />
              Reader
            </div>
            <h2 className="mt-2 text-2xl font-bold">Free</h2>
            <p className="mt-1 text-xs text-fg-muted">Forever · No account required</p>
            <ul className="mt-5 space-y-2.5 text-sm text-fg-muted">
              {[
                'All 46,464 passages across 6 sacred corpora',
                'Cross-Examine (/ask) with corpus silence verdicts',
                'Side-by-side Comparison (/compare) up to 8 passages',
                '11 Shared Figures across Arabic, Hebrew & Greek',
                '4-script + English lexicon & Semitic cognates',
                'Journeys, Walk Mode, Library & Collections',
              ].map((item) => (
                <li key={item} className="flex items-start gap-2">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-hidden />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>
          <Link href="/" className="btn btn-secondary mt-6 w-full justify-center">
            Start reading
          </Link>
        </section>

        {/* Scholar */}
        <section className="flex flex-col justify-between rounded-2xl border-2 border-accent bg-panel/40 p-6 shadow-sm">
          <div>
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-2 text-xs font-medium uppercase tracking-wider text-accent">
                <Sparkles className="h-4 w-4" aria-hidden />
                Ilm Scholar
              </span>
              <span className="rounded-full bg-accent-soft px-2.5 py-0.5 text-[11px] font-medium text-accent">
                Most popular
              </span>
            </div>
            <h2 className="mt-2 text-2xl font-bold">
              $7 <span className="text-sm font-normal text-fg-muted">/ month</span>
            </h2>
            <p className="mt-1 text-xs text-fg-muted">For students, teachers, clergy &amp; researchers</p>
            <ul className="mt-5 space-y-2.5 text-sm text-fg">
              {[
                'Everything in Free',
                'Cross-device Workspace Sync via license key (phone + desktop)',
                'Full JSON Workspace Backup & Restore',
                'BibTeX (.bib) academic citations & Print/PDF study guides',
                'Directly funds ad-free, open-source hosting',
              ].map((item) => (
                <li key={item} className="flex items-start gap-2">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-accent" aria-hidden />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>
          {scholarCheckout ? (
            <a
              href={scholarCheckout}
              target="_blank"
              rel="noreferrer"
              className="btn btn-primary mt-6 w-full justify-center"
            >
              Get Ilm Scholar
              <ExternalLink className="h-3.5 w-3.5" aria-hidden />
            </a>
          ) : (
            <Link href="/contact" className="btn btn-primary mt-6 w-full justify-center">
              Request Scholar Key
            </Link>
          )}
        </section>

        {/* Developer API */}
        <section className="flex flex-col justify-between rounded-2xl border border-line bg-bg p-6">
          <div>
            <div className="flex items-center gap-2 text-xs font-medium uppercase tracking-wider text-fg-faint">
              <Code2 className="h-4 w-4" aria-hidden />
              Developer &amp; Research API
            </div>
            <h2 className="mt-2 text-2xl font-bold">
              $29 <span className="text-sm font-normal text-fg-muted">/ month</span>
            </h2>
            <p className="mt-1 text-xs text-fg-muted">For apps, researchers &amp; content pipelines</p>
            <ul className="mt-5 space-y-2.5 text-sm text-fg-muted">
              {[
                'Everything in Ilm Scholar',
                'Dedicated X-API-Key (1,200 req/min sustained)',
                'JSON access to /search, /cross-examine, /compare, /figures & /lexicon',
                'Explicit provenance tags (jev / laya / local / derived) on every score',
                'Usage telemetry via GET /api/license/me',
              ].map((item) => (
                <li key={item} className="flex items-start gap-2">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-hidden />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>
          <div className="mt-6 flex flex-col gap-2">
            {apiCheckout ? (
              <a
                href={apiCheckout}
                target="_blank"
                rel="noreferrer"
                className="btn btn-secondary w-full justify-center"
              >
                Subscribe · $29/mo
                <ExternalLink className="h-3.5 w-3.5" aria-hidden />
              </a>
            ) : null}
            <p className="text-center text-[11px] text-fg-faint">
              Monthly subscription · key issued after payment
            </p>
            <Link href="/developers" className="text-center text-xs text-accent hover:underline">
              Read API documentation →
            </Link>
          </div>
        </section>
      </div>

      <ClaimKeyForm onActivated={setActiveLicense} />

      {/* Study Packs & Commercial License */}
      <div className="mt-8 grid gap-5 md:grid-cols-2">
        <section className="rounded-2xl border border-line bg-panel/40 p-6">
          <h3 className="text-base font-semibold">Curated Primary-Source Study Packs · $9 one-time</h3>
          <p className="mt-1.5 text-sm leading-relaxed text-fg-muted">
            Printable PDF + Markdown/Obsidian study bundles assembled directly from Ilm&rsquo;s corpus (11 Shared Figures Across 3 Scripts, 30 KJV Words That Changed Meaning, and Comparative Themes) — zero commentary, citation-verified.
          </p>
          {packCheckout ? (
            <a
              href={packCheckout}
              target="_blank"
              rel="noreferrer"
              className="mt-4 inline-flex items-center gap-1.5 text-sm font-medium text-accent hover:underline"
            >
              Order Study Pack
              <ExternalLink className="h-3.5 w-3.5" aria-hidden />
            </a>
          ) : (
            <Link href="/contact" className="mt-4 inline-flex items-center gap-1.5 text-sm font-medium text-accent hover:underline">
              Contact to order →
            </Link>
          )}
        </section>

        <section className="rounded-2xl border border-line bg-panel/40 p-6">
          <h3 className="flex items-center gap-2 text-base font-semibold">
            <Building2 className="h-4 w-4 text-accent" aria-hidden />
            Institutional &amp; AGPL-3.0 Commercial License
          </h3>
          <p className="mt-1.5 text-sm leading-relaxed text-fg-muted">
            Seminaries, universities, and companies wanting custom syllabus Journeys, higher-rate institutional API access (2,400 req/min), or a closed-source commercial license outside AGPL-3.0.
          </p>
          <Link href="/contact" className="mt-4 inline-flex items-center gap-1.5 text-sm font-medium text-accent hover:underline">
            Contact for institutional licensing →
          </Link>
        </section>
      </div>

      {/* Activate License / Cross-Device Sync */}
      <section className="mt-8 rounded-2xl border border-line bg-bg p-6">
        <h3 className="flex items-center gap-2 text-base font-semibold">
          <KeyRound className="h-4 w-4 text-accent" aria-hidden />
          Already have a license key? Activate &amp; sync this device
        </h3>
        <p className="mt-1 text-xs text-fg-muted">
          Paste your <code className="font-mono">ilm_sch_…</code> or <code className="font-mono">ilm_dev_…</code> key below. Any passages already saved on this browser will be merged into your synced workspace automatically.
        </p>

        <form onSubmit={(e) => void handleActivate(e)} className="mt-4 flex flex-wrap gap-2">
          <input
            type="text"
            value={keyInput}
            onChange={(e) => setKeyInput(e.target.value)}
            placeholder="ilm_sch_…"
            aria-label="License key"
            className="h-10 min-w-[240px] flex-1 rounded-xl border border-line bg-panel px-3.5 font-mono text-sm text-fg outline-none focus:border-accent"
          />
          <button
            type="submit"
            disabled={activating || !keyInput.trim()}
            className="btn btn-primary h-10 px-5"
          >
            {activating ? 'Activating…' : 'Activate & Sync'}
          </button>
        </form>

        {message ? (
          <p
            className={`mt-3 text-xs ${
              message.kind === 'ok' ? 'text-emerald-700 dark:text-emerald-300' : 'text-red-700 dark:text-red-300'
            }`}
          >
            {message.text}
          </p>
        ) : null}
      </section>
    </Page>
  );
}
