'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import {
  Check,
  ExternalLink,
  KeyRound,
  ShieldCheck,
  Sparkles,
  BookOpen,
  Code2,
  Building2,
  GraduationCap,
} from 'lucide-react';
import type { LicenseInfo } from '@ilm/shared';
import { Page, PageHeader } from '@/components/Shell';
import { api, ApiError } from '@/lib/api';
import {
  scholarUrl,
  scholarAnnualUrl,
  apiTierUrl,
  studyPackUrl,
  classPassUrl,
} from '@/lib/support';
import { contactAddress } from '@/lib/contact';
import { track } from '@/lib/events';
import { ClaimKeyForm } from '@/components/ClaimKeyForm';
import { FreeApiKeyForm } from '@/components/FreeApiKeyForm';

type Billing = 'monthly' | 'annual';

export function PricingClient() {
  const t = useTranslations('pricing');
  const [activeLicense, setActiveLicense] = useState<LicenseInfo | null>(null);
  const [keyInput, setKeyInput] = useState('');
  const [activating, setActivating] = useState(false);
  const [message, setMessage] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [justPurchased, setJustPurchased] = useState(false);
  const [billing, setBilling] = useState<Billing>('monthly');

  const monthlyScholarUrl = scholarUrl();
  const annualScholarUrl = scholarAnnualUrl();
  // Monthly checkout by default; the yearly toggle uses the separate
  // annual link so it never silently charges the monthly price.
  const scholarCheckout = billing === 'annual' ? annualScholarUrl || undefined : monthlyScholarUrl;
  const apiCheckout = apiTierUrl();
  const packCheckout = studyPackUrl();
  const classCheckout = classPassUrl();
  const contact = contactAddress();

  // Square redirects here with ?purchased=1 after checkout. Read it after
  // mount so the page stays statically renderable.
  useEffect(() => {
    const purchased = new URLSearchParams(window.location.search).get('purchased') === '1';
    setJustPurchased(purchased);
    track('pricing_view');
    if (purchased) track('purchase_complete');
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

  const usageLabel = activeLicense
    ? activeLicense.monthlyQuota > 0
      ? t('usageMonthly', {
          used: activeLicense.monthlyUsage ?? 0,
          quota: activeLicense.monthlyQuota.toLocaleString(),
        })
      : activeLicense.dailyQuota > 0
        ? t('usageDaily', { quota: activeLicense.dailyQuota.toLocaleString() })
        : t('usageUnlimited')
    : '';

  const savantUsage =
    activeLicense?.savantQuota != null
      ? t('usageSavant', {
          used: activeLicense.savantUsage ?? 0,
          quota: activeLicense.savantQuota.toLocaleString(),
        })
      : '';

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
      track('license_activated');
      setMessage({
        kind: 'ok',
        text: t('activated', { tier: res.license.tier, prefix: res.license.keyPrefix }),
      });
    } catch (caught) {
      setMessage({ kind: 'err', text: caught instanceof ApiError ? caught.message : t('activateFailed') });
    } finally {
      setActivating(false);
    }
  };

  return (
    <Page wide>
      <PageHeader title={t('title')} description={t('intro')} />

      <div className="mb-8 rounded-2xl border border-accent/30 bg-accent-soft/40 px-4 py-3">
        <p className="text-sm font-medium text-fg">{t('freeForever')}</p>
        <p className="mt-1 text-xs text-fg-muted">{t('donationNote')}</p>
      </div>

      {justPurchased ? (
        <div className="mb-6 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-900 dark:text-emerald-200">
          {t('purchased')}
          {contact ? (
            <>
              {' '}
              <a href={`mailto:${contact}`} className="underline underline-offset-4">
                {contact}
              </a>
              .
            </>
          ) : null}
        </div>
      ) : null}

      {activeLicense ? (
        <div className="mb-8 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-900 dark:text-emerald-200">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden />
            <span>
              {t('active', {
                tier: activeLicense.tier,
                prefix: activeLicense.keyPrefix,
                rate: activeLicense.rateLimitPerMin.toLocaleString(),
                usage: usageLabel,
              })}
            </span>
            {savantUsage ? <span className="text-xs opacity-80">{savantUsage}</span> : null}
          </div>
          <Link href="/library" className="text-xs font-medium underline underline-offset-4">
            {t('openLibrary')}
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
              {t('freeLabel')}
            </div>
            <h2 className="mt-2 text-2xl font-bold">{t('freeName')}</h2>
            <p className="mt-1 text-xs text-fg-muted">{t('freeTagline')}</p>
            <ul className="mt-5 space-y-2.5 text-sm text-fg-muted">
              {(t.raw('freeFeatures') as string[]).map((item) => (
                <li key={item} className="flex items-start gap-2">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-hidden />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>
          <Link href="/" className="btn btn-secondary mt-6 w-full justify-center">
            {t('startReading')}
          </Link>
        </section>

        {/* Scholar */}
        <section className="flex flex-col justify-between rounded-2xl border-2 border-accent bg-panel/40 p-6 shadow-sm">
          <div>
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-2 text-xs font-medium uppercase tracking-wider text-accent">
                <Sparkles className="h-4 w-4" aria-hidden />
                {t('scholarLabel')}
              </span>
              <span className="rounded-full bg-accent-soft px-2.5 py-0.5 text-[11px] font-medium text-accent">
                {t('mostPopular')}
              </span>
            </div>
            <p className="mt-3 text-xs text-fg-muted">{t('scholarTagline')}</p>

            <div className="mt-3 grid grid-cols-2 gap-1 rounded-lg border border-line bg-bg p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setBilling('monthly')}
                className={`rounded-md px-2 py-1.5 font-medium ${
                  billing === 'monthly' ? 'bg-accent text-white' : 'text-fg-muted'
                }`}
                aria-pressed={billing === 'monthly'}
              >
                {t('billingMonthly')}
              </button>
              <button
                type="button"
                onClick={() => setBilling('annual')}
                className={`rounded-md px-2 py-1.5 font-medium ${
                  billing === 'annual' ? 'bg-accent text-white' : 'text-fg-muted'
                }`}
                aria-pressed={billing === 'annual'}
              >
                {t('billingYearly')}
              </button>
            </div>

            <h2 className="mt-3 text-2xl font-bold">
              {billing === 'annual' ? '$60' : '$9'}{' '}
              <span className="text-sm font-normal text-fg-muted">
                {billing === 'annual' ? t('perYear') : t('perMonth')}
              </span>
            </h2>
            {billing === 'annual' ? (
              <p className="mt-1 text-[11px] text-fg-faint">{t('annualNote')}</p>
            ) : null}

            <ul className="mt-4 space-y-2.5 text-sm text-fg">
              {(t.raw('scholarFeatures') as string[]).map((item) => (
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
              onClick={() => track(billing === 'annual' ? 'checkout_click_scholar_annual' : 'checkout_click_scholar')}
              className="btn btn-primary mt-6 w-full justify-center"
            >
              {t('getScholar')}
              <ExternalLink className="h-3.5 w-3.5" aria-hidden />
            </a>
          ) : (
            <Link
              href="/contact"
              onClick={() => track('checkout_click_scholar_contact')}
              className="btn btn-primary mt-6 w-full justify-center"
            >
              {t('requestScholar')}
            </Link>
          )}
        </section>

        {/* Developer API */}
        <section className="flex flex-col justify-between rounded-2xl border border-line bg-bg p-6">
          <div>
            <div className="flex items-center gap-2 text-xs font-medium uppercase tracking-wider text-fg-faint">
              <Code2 className="h-4 w-4" aria-hidden />
              {t('apiLabel')}
            </div>
            <h2 className="mt-2 text-2xl font-bold">
              $29 <span className="text-sm font-normal text-fg-muted">{t('perMonth')}</span>
            </h2>
            <p className="mt-1 text-xs text-fg-muted">{t('apiTagline')}</p>
            <ul className="mt-5 space-y-2.5 text-sm text-fg-muted">
              {(t.raw('apiFeatures') as string[]).map((item) => (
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
                onClick={() => track('checkout_click_api')}
                className="btn btn-secondary w-full justify-center"
              >
                {t('subscribe')}
                <ExternalLink className="h-3.5 w-3.5" aria-hidden />
              </a>
            ) : (
              <Link
                href="/contact"
                onClick={() => track('checkout_click_api_contact')}
                className="btn btn-secondary w-full justify-center"
              >
                {t('requestScholar')}
              </Link>
            )}
            <p className="text-center text-[11px] text-fg-faint">{t('apiNote')}</p>
            <Link href="/developers" className="text-center text-xs text-accent hover:underline">
              {t('apiDocs')}
            </Link>
          </div>
        </section>
      </div>

      {/* Free developer tier: self-serve key, separate from the reader tier. */}
      <section className="mt-6 rounded-2xl border border-dashed border-line bg-panel/30 p-6">
        <h3 className="flex items-center gap-2 text-base font-semibold">
          <KeyRound className="h-4 w-4 shrink-0 text-accent" aria-hidden />
          {t('freeApiTitle')}
        </h3>
        <p className="mt-1 text-sm text-fg-muted">{t('freeApiBody')}</p>
        <p className="mt-1 text-xs text-fg-faint">{t('freeApiNote')}</p>
        <FreeApiKeyForm onActivated={setActiveLicense} />
      </section>

      <ClaimKeyForm onActivated={setActiveLicense} />

      {/* Study Packs, Class Pass & Commercial License */}
      <div className="mt-8 grid gap-5 md:grid-cols-2 lg:grid-cols-3">
        <section className="rounded-2xl border border-line bg-panel/40 p-6">
          <h3 className="text-base font-semibold">{t('packsTitle')}</h3>
          <p className="mt-1.5 text-sm leading-relaxed text-fg-muted">{t('packsBody')}</p>
          {packCheckout ? (
            <a
              href={packCheckout}
              target="_blank"
              rel="noreferrer"
              onClick={() => track('checkout_click_pack')}
              className="mt-4 inline-flex items-center gap-1.5 text-sm font-medium text-accent hover:underline"
            >
              {t('orderPack')}
              <ExternalLink className="h-3.5 w-3.5" aria-hidden />
            </a>
          ) : (
            <Link
              href="/contact"
              onClick={() => track('checkout_click_pack_contact')}
              className="mt-4 inline-flex items-center gap-1.5 text-sm font-medium text-accent hover:underline"
            >
              {t('contactOrder')}
            </Link>
          )}
        </section>

        <section className="rounded-2xl border border-line bg-panel/40 p-6">
          <h3 className="flex items-center gap-2 text-base font-semibold">
            <GraduationCap className="h-4 w-4 shrink-0 text-accent" aria-hidden />
            {t('classPassTitle')}
          </h3>
          <p className="mt-1.5 text-sm leading-relaxed text-fg-muted">{t('classPassBody')}</p>
          {classCheckout ? (
            <a
              href={classCheckout}
              target="_blank"
              rel="noreferrer"
              onClick={() => track('checkout_click_class')}
              className="mt-4 inline-flex items-center gap-1.5 text-sm font-medium text-accent hover:underline"
            >
              {t('classPassCta')}
              <ExternalLink className="h-3.5 w-3.5" aria-hidden />
            </a>
          ) : (
            <Link
              href="/contact"
              onClick={() => track('checkout_click_class_contact')}
              className="mt-4 inline-flex items-center gap-1.5 text-sm font-medium text-accent hover:underline"
            >
              {t('classPassCta')}
            </Link>
          )}
          <p className="mt-2 text-[11px] leading-relaxed text-fg-faint">{t('classPassNote')}</p>
        </section>

        <section className="rounded-2xl border border-line bg-panel/40 p-6">
          <h3 className="flex items-center gap-2 text-base font-semibold">
            <Building2 className="h-4 w-4 shrink-0 text-accent" aria-hidden />
            {t('instTitle')}
          </h3>
          <p className="mt-1.5 text-sm leading-relaxed text-fg-muted">{t('instBody')}</p>
          <Link
            href="/contact"
            onClick={() => track('checkout_click_institutional')}
            className="mt-4 inline-flex items-center gap-1.5 text-sm font-medium text-accent hover:underline"
          >
            {t('contactInst')}
          </Link>
        </section>
      </div>

      {/* Activate License / Cross-Device Sync */}
      <section className="mt-8 rounded-2xl border border-line bg-bg p-6">
        <h3 className="flex items-center gap-2 text-base font-semibold">
          <KeyRound className="h-4 w-4 text-accent" aria-hidden />
          {t('activateTitle')}
        </h3>
        <p className="mt-1 text-xs text-fg-muted">{t('activateBody')}</p>

        <form onSubmit={(e) => void handleActivate(e)} className="mt-4 flex flex-wrap gap-2">
          <input
            type="text"
            value={keyInput}
            onChange={(e) => setKeyInput(e.target.value)}
            placeholder={t('activatePlaceholder')}
            aria-label={t('activateLabel')}
            className="h-10 min-w-[240px] flex-1 rounded-xl border border-line bg-panel px-3.5 font-mono text-sm text-fg outline-none focus:border-accent"
          />
          <button type="submit" disabled={activating || !keyInput.trim()} className="btn btn-primary h-10 px-5">
            {activating ? t('activating') : t('activateButton')}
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