'use client';

import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { Activity, AlertTriangle, Check, Copy, KeyRound, Loader2, RefreshCw, Trash2 } from 'lucide-react';
import type { LicenseInfo, ObservabilitySnapshot } from '@ilm/shared';
import { Page, PageHeader } from '@/components/Shell';
import { api, ApiError } from '@/lib/api';
import { evaluateObservabilityAlerts } from '@/lib/admin-observability';
import { ObservabilityPanel } from './ObservabilityPanel';

const TOKEN_KEY = 'ilm_admin_token';
const AUTO_REFRESH_MS = 15_000;

type AdminTab = 'licensing' | 'observability';
type UsageRow = { day: string; tool: string; calls: number; errors: number; keyPrefix: string; tier: string; email: string | null; dailyQuota: number };

/**
 * Operator console for licensing.
 *
 * The token lives in sessionStorage only: it is never sent to the web server,
 * only from the browser to the API through the proxy, and it disappears with
 * the tab. This page is internal tooling, so it is not part of the reader UI.
 */
export function AdminClient() {
  const params = useParams<{ locale?: string }>();
  const locale = typeof params?.locale === 'string' ? params.locale : 'en';

  const [activeTab, setActiveTab] = useState<AdminTab>('licensing');
  const [token, setToken] = useState('');
  const [licenses, setLicenses] = useState<LicenseInfo[] | null>(null);
  const [usage, setUsage] = useState<UsageRow[] | null>(null);
  const [observability, setObservability] = useState<ObservabilitySnapshot | null>(null);
  const [obsError, setObsError] = useState<string | null>(null);
  const [obsBusy, setObsBusy] = useState(false);
  const [obsUpdatedAt, setObsUpdatedAt] = useState<Date | null>(null);
  const [autoRefresh, setAutoRefresh] = useState(false);
  const [mintedKey, setMintedKey] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [tier, setTier] = useState('developer');
  const [email, setEmail] = useState('');
  const [dailyQuota, setDailyQuota] = useState('10000');
  const [rateLimit, setRateLimit] = useState('1200');
  const [expiresInDays, setExpiresInDays] = useState('31');
  const [squareSubscriptionId, setSquareSubscriptionId] = useState('');

  const refreshObservability = useCallback(async (value: string) => {
    if (!value.trim()) return;
    setObsBusy(true);
    setObsError(null);
    try {
      const snapshot = await api.admin.observability(value);
      setObservability(snapshot);
      setObsUpdatedAt(new Date());
    } catch (caught) {
      setObsError(caught instanceof ApiError ? caught.message : 'Could not fetch observability metrics.');
    } finally {
      setObsBusy(false);
    }
  }, []);

  const load = useCallback(async (value: string) => {
    if (!value.trim()) return;
    setBusy(true);
    setError(null);
    setObsError(null);
    try {
      const [licenseData, usageData, obsResult] = await Promise.all([
        api.admin.licenses(value),
        api.admin.mcpUsage(value, 7),
        api.admin.observability(value).then(
          (data) => ({ ok: true as const, data }),
          (caught) => ({ ok: false as const, caught })
        ),
      ]);
      setLicenses(licenseData.licenses);
      setUsage(usageData.rows);
      if (obsResult.ok) {
        setObservability(obsResult.data);
        setObsUpdatedAt(new Date());
      } else {
        setObsError(
          obsResult.caught instanceof ApiError
            ? obsResult.caught.message
            : 'Could not fetch observability metrics.'
        );
      }
      sessionStorage.setItem(TOKEN_KEY, value);
    } catch (caught) {
      setLicenses(null);
      setUsage(null);
      setObservability(null);
      setError(caught instanceof ApiError ? caught.message : 'Could not reach the admin API.');
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    const stored = sessionStorage.getItem(TOKEN_KEY);
    if (!stored) return;
    setToken(stored);
    void load(stored);
  }, [load]);

  useEffect(() => {
    if (!autoRefresh || activeTab !== 'observability' || !licenses || !token.trim()) return;
    const tick = () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      void refreshObservability(token);
    };
    const id = window.setInterval(tick, AUTO_REFRESH_MS);
    return () => window.clearInterval(id);
  }, [autoRefresh, activeTab, licenses, token, refreshObservability]);

  const mint = async () => {
    setBusy(true);
    setError(null);
    setMintedKey(null);
    try {
      const result = await api.admin.mint(token, {
        tier,
        ...(email.trim() ? { email: email.trim() } : {}),
        ...(Number.isFinite(Number(dailyQuota)) ? { dailyQuota: Number(dailyQuota) } : {}),
        ...(Number.isFinite(Number(rateLimit)) ? { rateLimitPerMin: Number(rateLimit) } : {}),
        ...(Number.isFinite(Number(expiresInDays)) && Number(expiresInDays) > 0 ? { expiresInDays: Number(expiresInDays) } : {}),
        ...(squareSubscriptionId.trim() ? { squareSubscriptionId: squareSubscriptionId.trim() } : {}),
      });
      setMintedKey(result.rawKey);
      setEmail('');
      setSquareSubscriptionId('');
      await load(token);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Could not mint a key.');
    } finally {
      setBusy(false);
    }
  };

  const revoke = async (id: string, prefix: string) => {
    if (!window.confirm(`Revoke ${prefix}…? This cannot be undone.`)) return;
    setBusy(true);
    try {
      await api.admin.revoke(token, id);
      await load(token);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Could not revoke the key.');
    } finally {
      setBusy(false);
    }
  };

  const copyKey = async () => {
    if (!mintedKey) return;
    try {
      await navigator.clipboard.writeText(mintedKey);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard unavailable.
    }
  };

  const field = 'h-9 w-full rounded-lg border border-line bg-panel px-2.5 text-sm text-fg outline-none focus:border-accent';
  const alertCount = observability ? evaluateObservabilityAlerts(observability).length : 0;

  return (
    <Page wide>
      <PageHeader
        title="Operator console"
        description="Mint, inspect and revoke API keys, review MCP usage, and monitor live API observability. The operator token stays in this tab."
      />

      <div className="mb-6 flex flex-col gap-2 sm:flex-row">
        <input
          type="password"
          value={token}
          onChange={(event) => setToken(event.target.value)}
          placeholder="ADMIN_TOKEN"
          aria-label="Admin token"
          className={field}
        />
        <button type="button" onClick={() => void load(token)} disabled={busy || !token.trim()} className="btn btn-primary h-9 shrink-0">
          {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <KeyRound className="h-4 w-4" aria-hidden />}
          Unlock
        </button>
        <button type="button" onClick={() => void load(token)} disabled={busy || !licenses} className="btn btn-secondary h-9 shrink-0" aria-label="Refresh">
          <RefreshCw className="h-4 w-4" aria-hidden />
        </button>
      </div>

      {error ? (
        <p
          role="alert"
          aria-live="assertive"
          className="mb-5 flex items-start gap-2 rounded-xl border border-status-danger-border bg-status-danger-bg p-4 text-sm text-status-danger-fg"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          {error}
        </p>
      ) : null}

      {mintedKey ? (
        <section className="mb-6 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-4">
          <p className="text-xs font-medium uppercase tracking-wider text-emerald-800 dark:text-emerald-300">
            New key — shown once
          </p>
          <div className="mt-2 flex flex-col gap-2 sm:flex-row sm:items-center">
            <code className="min-w-0 flex-1 break-all rounded-lg border border-emerald-500/30 bg-bg px-3 py-2 font-mono text-xs text-fg">
              {mintedKey}
            </code>
            <button type="button" onClick={() => void copyKey()} className="btn btn-secondary h-9 shrink-0">
              {copied ? <Check className="h-4 w-4 text-emerald-600" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />}
              {copied ? 'Copied' : 'Copy'}
            </button>
          </div>
          <p className="mt-2 text-xs text-emerald-800/80 dark:text-emerald-300/80">
            Only the hash is stored. Send this to the buyer now; it cannot be shown again.
          </p>
        </section>
      ) : null}

      {licenses ? (
        <div className="space-y-6">
          <div
            role="tablist"
            aria-label="Operator console sections"
            className="inline-flex items-center gap-1 rounded-xl border border-line bg-raised p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'licensing'}
              onClick={() => setActiveTab('licensing')}
              className={`inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                activeTab === 'licensing'
                  ? 'bg-accent text-accent-fg'
                  : 'text-fg-muted hover:text-fg'
              }`}
            >
              <KeyRound className="h-3.5 w-3.5" aria-hidden />
              Licensing
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'observability'}
              onClick={() => setActiveTab('observability')}
              className={`inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                activeTab === 'observability'
                  ? 'bg-accent text-accent-fg'
                  : 'text-fg-muted hover:text-fg'
              }`}
            >
              <Activity className="h-3.5 w-3.5" aria-hidden />
              Observability
              {alertCount > 0 ? (
                <span className="rounded-full border border-status-warn-border bg-status-warn-bg px-1.5 py-0.5 font-mono text-xs text-status-warn-fg tabular-nums">
                  {alertCount}
                </span>
              ) : null}
            </button>
          </div>

          {activeTab === 'observability' ? (
            <ObservabilityPanel
              snapshot={observability}
              locale={locale}
              lastUpdatedAt={obsUpdatedAt}
              autoRefresh={autoRefresh}
              busy={obsBusy || busy}
              error={obsError}
              onToggleAutoRefresh={() => setAutoRefresh((prev) => !prev)}
              onRefresh={() => void refreshObservability(token)}
            />
          ) : (
            <div className="space-y-6">
              <section className="rounded-2xl border border-line bg-panel/40 p-4">
            <h2 className="mb-3 text-sm font-semibold">Mint a key</h2>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-6">
              <label className="text-xs text-fg-muted">
                Tier
                <select value={tier} onChange={(event) => setTier(event.target.value)} className={field}>
                  <option value="scholar">scholar</option>
                  <option value="developer">developer</option>
                  <option value="institution">institution</option>
                </select>
              </label>
              <label className="text-xs text-fg-muted lg:col-span-2">
                Email
                <input value={email} onChange={(event) => setEmail(event.target.value)} placeholder="buyer@example.com" className={field} />
              </label>
              <label className="text-xs text-fg-muted">
                Req/min
                <input value={rateLimit} onChange={(event) => setRateLimit(event.target.value)} inputMode="numeric" className={field} />
              </label>
              <label className="text-xs text-fg-muted">
                MCP/day
                <input value={dailyQuota} onChange={(event) => setDailyQuota(event.target.value)} inputMode="numeric" className={field} />
              </label>
              <label className="text-xs text-fg-muted">
                Expires (days)
                <input value={expiresInDays} onChange={(event) => setExpiresInDays(event.target.value)} inputMode="numeric" className={field} />
              </label>
              <label className="text-xs text-fg-muted lg:col-span-2">
                Square subscription id (optional)
                <input value={squareSubscriptionId} onChange={(event) => setSquareSubscriptionId(event.target.value)} placeholder="sub_…" className={field} />
              </label>
            </div>
            <button type="button" onClick={() => void mint()} disabled={busy} className="btn btn-primary mt-3 h-9">
              {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <KeyRound className="h-4 w-4" aria-hidden />}
              Mint key
            </button>
          </section>

          <section className="rounded-2xl border border-line bg-panel/40 p-4">
            <h2 className="mb-3 text-sm font-semibold">Licenses ({licenses.length})</h2>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[42rem] text-start text-xs">
                <thead className="text-fg-muted">
                  <tr>
                    <th className="pb-1 text-start font-normal">Key</th>
                    <th className="pb-1 text-start font-normal">Tier</th>
                    <th className="pb-1 text-start font-normal">Email</th>
                    <th className="pb-1 text-start font-normal">Status</th>
                    <th className="pb-1 text-end font-normal">Used</th>
                    <th className="pb-1 text-end font-normal">MCP/day</th>
                    <th className="pb-1 text-start font-normal">Expires</th>
                    <th className="pb-1" />
                  </tr>
                </thead>
                <tbody>
                  {licenses.map((license) => (
                    <tr key={license.id} className="border-t border-line-soft">
                      <td className="py-1.5 font-mono">{license.keyPrefix}…</td>
                      <td className="py-1.5">{license.tier}</td>
                      <td className="py-1.5 text-fg-muted">{license.email ?? '—'}</td>
                      <td className="py-1.5">{license.status}</td>
                      <td className="py-1.5 text-end font-mono tabular-nums">{license.requestsUsed.toLocaleString()}</td>
                      <td className="py-1.5 text-end font-mono tabular-nums">{license.dailyQuota.toLocaleString()}</td>
                      <td className="py-1.5 text-fg-muted">{license.expiresAt ? license.expiresAt.slice(0, 10) : 'never'}</td>
                      <td className="py-1.5 text-end">
                        <button
                          type="button"
                          onClick={() => void revoke(license.id, license.keyPrefix)}
                          disabled={busy || license.status === 'revoked'}
                          aria-label={`Revoke ${license.keyPrefix}`}
                          className="rounded p-1 text-fg-muted hover:bg-red-500/10 hover:text-red-600 disabled:opacity-30"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="rounded-2xl border border-line bg-panel/40 p-4">
            <h2 className="mb-3 text-sm font-semibold">MCP usage, last 7 days</h2>
            {usage && usage.length > 0 ? (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[28rem] text-start text-xs">
                  <thead className="text-fg-muted">
                    <tr>
                      <th className="pb-1 text-start font-normal">Day</th>
                      <th className="pb-1 text-start font-normal">Tool</th>
                      <th className="pb-1 text-start font-normal">Key</th>
                      <th className="pb-1 text-end font-normal">Calls</th>
                      <th className="pb-1 text-end font-normal">Errors</th>
                    </tr>
                  </thead>
                  <tbody>
                    {usage.map((row, i) => (
                      <tr key={`${row.day}-${row.tool}-${row.keyPrefix}-${i}`} className="border-t border-line-soft">
                        <td className="py-1.5 font-mono">{row.day}</td>
                        <td className="py-1.5 font-mono">{row.tool}</td>
                        <td className="py-1.5 font-mono text-fg-muted">{row.keyPrefix}…</td>
                        <td className="py-1.5 text-end font-mono tabular-nums">{row.calls.toLocaleString()}</td>
                        <td className="py-1.5 text-end font-mono tabular-nums">{row.errors.toLocaleString()}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="text-sm text-fg-muted">No keyed MCP calls yet.</p>
            )}
          </section>
            </div>
          )}
        </div>
      ) : null}
    </Page>
  );
}
