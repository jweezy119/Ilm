'use client';

import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Check, Copy, KeyRound, Loader2, RefreshCw, Trash2 } from 'lucide-react';
import type { LicenseInfo } from '@ilm/shared';
import { Page, PageHeader } from '@/components/Shell';
import { api, ApiError } from '@/lib/api';

const TOKEN_KEY = 'ilm_admin_token';

type UsageRow = { day: string; tool: string; calls: number; errors: number; keyPrefix: string; tier: string; email: string | null; dailyQuota: number };

/**
 * Operator console for licensing.
 *
 * The token lives in sessionStorage only: it is never sent to the web server,
 * only from the browser to the API through the proxy, and it disappears with
 * the tab. This page is internal tooling, so it is not part of the reader UI.
 */
export function AdminClient() {
  const [token, setToken] = useState('');
  const [licenses, setLicenses] = useState<LicenseInfo[] | null>(null);
  const [usage, setUsage] = useState<UsageRow[] | null>(null);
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

  const load = useCallback(async (value: string) => {
    if (!value.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const [licenseData, usageData] = await Promise.all([
        api.admin.licenses(value),
        api.admin.mcpUsage(value, 7),
      ]);
      setLicenses(licenseData.licenses);
      setUsage(usageData.rows);
      sessionStorage.setItem(TOKEN_KEY, value);
    } catch (caught) {
      setLicenses(null);
      setUsage(null);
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

  return (
    <Page wide>
      <PageHeader
        title="Licensing console"
        description="Mint, inspect and revoke API keys, and see per-key MCP usage. The operator token stays in this tab."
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
        <p className="mb-5 flex items-start gap-2 rounded-xl border border-red-300 bg-red-50 p-4 text-sm text-red-800 dark:border-red-800 dark:bg-red-950/50 dark:text-red-200">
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
              <table className="w-full min-w-[42rem] text-left text-xs">
                <thead className="text-fg-muted">
                  <tr>
                    <th className="pb-1 font-normal">Key</th>
                    <th className="pb-1 font-normal">Tier</th>
                    <th className="pb-1 font-normal">Email</th>
                    <th className="pb-1 font-normal">Status</th>
                    <th className="pb-1 text-right font-normal">Used</th>
                    <th className="pb-1 text-right font-normal">MCP/day</th>
                    <th className="pb-1 font-normal">Expires</th>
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
                      <td className="py-1.5 text-right font-mono">{license.requestsUsed.toLocaleString()}</td>
                      <td className="py-1.5 text-right font-mono">{license.dailyQuota.toLocaleString()}</td>
                      <td className="py-1.5 text-fg-muted">{license.expiresAt ? license.expiresAt.slice(0, 10) : 'never'}</td>
                      <td className="py-1.5 text-right">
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
                <table className="w-full min-w-[28rem] text-left text-xs">
                  <thead className="text-fg-muted">
                    <tr>
                      <th className="pb-1 font-normal">Day</th>
                      <th className="pb-1 font-normal">Tool</th>
                      <th className="pb-1 font-normal">Key</th>
                      <th className="pb-1 text-right font-normal">Calls</th>
                      <th className="pb-1 text-right font-normal">Errors</th>
                    </tr>
                  </thead>
                  <tbody>
                    {usage.map((row, i) => (
                      <tr key={`${row.day}-${row.tool}-${row.keyPrefix}-${i}`} className="border-t border-line-soft">
                        <td className="py-1.5 font-mono">{row.day}</td>
                        <td className="py-1.5 font-mono">{row.tool}</td>
                        <td className="py-1.5 font-mono text-fg-muted">{row.keyPrefix}…</td>
                        <td className="py-1.5 text-right font-mono">{row.calls.toLocaleString()}</td>
                        <td className="py-1.5 text-right font-mono">{row.errors.toLocaleString()}</td>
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
      ) : null}
    </Page>
  );
}
