'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { Check, Copy, ExternalLink } from 'lucide-react';
import { useQrCode } from '@/lib/useQrCode';
import { track } from '@/lib/events';
import type { CryptoOption, FiatOption } from '@/lib/support';

/**
 * Crypto address with a locally encoded QR, so the address never leaves the
 * page to be turned into an image by a third party.
 */
function CryptoRow({ option }: { option: CryptoOption }) {
  const t = useTranslations('support');
  const qr = useQrCode(option.address);
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(option.address);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard unavailable; the address stays selectable on screen.
    }
  };

  return (
    <li className="rounded-xl border border-line bg-panel/40 p-3">
      <div className="flex items-center gap-2">
        <span className="text-sm font-medium">{option.network}</span>
        <span className="text-xs text-fg-faint">{option.symbol}</span>
      </div>

      {qr ? (
        // A data URL, so next/image would add nothing: it is already inline and
        // there is no remote fetch to optimize.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={qr}
          alt={t('qrAlt', { network: option.network })}
          width={160}
          height={160}
          className="mt-2 rounded bg-white p-1"
        />
      ) : (
        <div className="mt-2 h-40 w-40 animate-pulse rounded bg-panel" aria-hidden />
      )}

      <p className="mt-2 break-all font-mono text-[11px] text-fg-muted">{option.address}</p>
      <button
        type="button"
        onClick={() => void copy()}
        className="mt-2 inline-flex items-center gap-1.5 text-xs text-accent hover:underline"
      >
        {copied ? <Check className="h-3.5 w-3.5" aria-hidden /> : <Copy className="h-3.5 w-3.5" aria-hidden />}
        {copied ? t('copied') : t('copyAddress')}
      </button>
    </li>
  );
}

/**
 * The donation rails, rendered only for what is configured.
 *
 * Every rail is optional and independently hideable: an unconfigured currency
 * or network simply does not appear, and a malformed one is dropped by the
 * parsers rather than shown. Nothing here invents a destination.
 */
export function DonationOptions({
  fiat,
  crypto,
  x402,
}: {
  fiat: FiatOption[];
  crypto: CryptoOption[];
  x402: boolean;
}) {
  const t = useTranslations('support');

  return (
    <div className="space-y-7">
      {fiat.length > 0 ? (
        <section>
          <h2 className="font-medium text-fg">{t('fiatTitle')}</h2>
          <p className="mt-1.5 text-[14px]">{t('fiatBody')}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            {fiat.map((option) => (
              <a
                key={option.currency}
                href={option.url}
                target="_blank"
                rel="noreferrer"
                onClick={() => track('donate_click')}
                className="inline-flex items-center gap-2 rounded-md bg-accent px-4 py-2 text-sm font-medium text-white underline-offset-4 hover:underline"
              >
                <ExternalLink className="h-3.5 w-3.5" aria-hidden />
                {t('giveIn', { currency: option.currency })}
              </a>
            ))}
          </div>
        </section>
      ) : null}

      {crypto.length > 0 ? (
        <section>
          <h2 className="font-medium text-fg">{t('cryptoTitle')}</h2>
          <p className="mt-1.5 text-[14px]">{t('cryptoBody')}</p>
          <ul className="mt-3 grid gap-3 sm:grid-cols-2">
            {crypto.map((option) => (
              <CryptoRow key={option.network} option={option} />
            ))}
          </ul>
        </section>
      ) : null}

      {x402 ? (
        <section>
          <h2 className="font-medium text-fg">{t('agentTitle')}</h2>
          <p className="mt-1.5 text-[14px]">{t('agentBody')}</p>
        </section>
      ) : null}
    </div>
  );
}
