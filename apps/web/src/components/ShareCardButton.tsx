'use client';

import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Check, Copy, Download, Loader2, Share2, ExternalLink, Link2, QrCode } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useQrCode } from '@/lib/useQrCode';
import { nextMenuIndex, trapTabIndex } from '@/lib/menu-nav';

export interface ShareCardButtonProps {
  /**
   * Path to the dynamic PNG card endpoint, e.g. `/og/passage?key=...`.
   * Omit it on pages with no card: the menu still offers link, QR and social.
   */
  cardUrl?: string;
  /** Filename used when saving the PNG or sharing it as a File. */
  filename: string;
  /** Title passed to Web Share API and social share intents. */
  title: string;
  /** Short quote or summary text accompanying the shared link. */
  shareText: string;
  /** Optional explicit share URL (defaults to current window.location.href). */
  shareUrl?: string;
  /** Button label override. */
  label?: string;
  className?: string;
}

/**
 * The one share control, used on passage, ask, weigh, compare and shared pages.
 *
 * - On mobile / Web Share Level 2 devices: one tap opens the OS share sheet with
 *   the generated PNG card, quote and link (or just quote and link when the page
 *   has no card).
 * - On desktop: a grouped popover with save/copy actions, the QR code, and the
 *   social targets.
 */
export function ShareCardButton({
  cardUrl,
  filename,
  title,
  shareText,
  shareUrl,
  label,
  className,
}: ShareCardButtonProps) {
  const t = useTranslations('share');
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [previewLoaded, setPreviewLoaded] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  // Only encode while the menu is open: most shares never look at the QR.
  const qrUrl = useQrCode(open ? resolvedUrl() : '', 240);

  useEffect(() => {
    if (!open) return;
    // A menu that opens without focus is unreachable by keyboard.
    menuRef.current?.querySelector<HTMLElement>('button, a')?.focus();

    const onPointerDown = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.focus();
        return;
      }

      const items = [...(menuRef.current?.querySelectorAll<HTMLElement>('button, a') ?? [])].filter(
        (element) => !element.hasAttribute('disabled')
      );
      const index = items.indexOf(document.activeElement as HTMLElement);
      const next =
        event.key === 'Tab'
          ? trapTabIndex(index, items.length, event.shiftKey)
          : nextMenuIndex(index, items.length, event.key);
      if (next !== null) {
        event.preventDefault();
        items[next]?.focus();
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  function resolvedUrl(): string {
    if (shareUrl) return shareUrl;
    return typeof window !== 'undefined' ? window.location.href : '';
  }

  const flash = (key: string) => {
    setDone(key);
    setTimeout(() => setDone(null), 1800);
  };

  async function fetchCardBlob(): Promise<Blob | null> {
    if (!cardUrl) return null;
    try {
      const res = await fetch(cardUrl);
      if (!res.ok) return null;
      return await res.blob();
    } catch {
      return null;
    }
  }

  async function handlePrimaryClick() {
    const url = resolvedUrl();
    const nav = typeof navigator !== 'undefined' ? navigator : undefined;

    if (nav && typeof nav.share === 'function') {
      setBusy(true);
      try {
        const blob = await fetchCardBlob();
        if (blob && typeof File !== 'undefined') {
          const file = new File([blob], filename, { type: 'image/png' });
          if (typeof nav.canShare === 'function' && nav.canShare({ files: [file] })) {
            await nav.share({ title, text: shareText, url, files: [file] });
            setBusy(false);
            return;
          }
        }
        await nav.share({ title, text: shareText, url });
        setBusy(false);
        return;
      } catch (err) {
        setBusy(false);
        // A cancelled sheet is an ordinary outcome; anything else falls back.
        if (err instanceof Error && err.name === 'AbortError') return;
      }
    }

    setOpen((value) => !value);
  }

  async function handleDownloadPng() {
    setBusy(true);
    try {
      const blob = await fetchCardBlob();
      if (!blob) return;
      const objectUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = objectUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
      flash('card');
    } finally {
      setBusy(false);
    }
  }

  async function copy(value: string, key: string) {
    try {
      await navigator.clipboard.writeText(value);
      flash(key);
    } catch {
      // Clipboard unavailable.
    }
  }

  function handleDownloadQr() {
    if (!qrUrl) return;
    const a = document.createElement('a');
    a.href = qrUrl;
    a.download = `${filename.replace(/\.png$/, '')}-qr.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    flash('qr');
  }

  const encodedUrl = encodeURIComponent(resolvedUrl());
  const encodedText = encodeURIComponent(shareText);
  const xIntent = `https://twitter.com/intent/tweet?text=${encodedText}&url=${encodedUrl}`;
  const whatsappIntent = `https://wa.me/?text=${encodeURIComponent(`${shareText}\n${resolvedUrl()}`)}`;
  const telegramIntent = `https://t.me/share/url?url=${encodedUrl}&text=${encodedText}`;
  const redditIntent = `https://www.reddit.com/submit?url=${encodedUrl}&title=${encodedText}`;
  // A mailto has no length limit, so the quote travels with the link.
  const emailIntent = `mailto:?subject=${encodeURIComponent(title)}&body=${encodeURIComponent(`${shareText}\n\n${resolvedUrl()}`)}`;

  // Copied/downloaded states are announced, not just re-rendered.
  const doneLabel =
    done === 'quote'
      ? t('copiedQuote')
      : done === 'link'
        ? t('copiedLink')
        : done === 'card'
          ? t('cardSaved')
          : done === 'qr'
            ? t('qrSaved')
            : '';

  const itemClass =
    'flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium text-fg transition-colors hover:bg-panel';
  const headingClass = 'px-3 pb-1 pt-2 text-[11px] font-medium uppercase tracking-wider text-fg-faint';

  const socialTargets = [
    { href: xIntent, label: t('shareX'), external: true },
    { href: whatsappIntent, label: t('shareWhatsapp'), external: true },
    { href: telegramIntent, label: t('telegram'), external: true },
    { href: redditIntent, label: t('reddit'), external: true },
    { href: emailIntent, label: t('email'), external: false },
  ];

  return (
    <div ref={containerRef} className="relative inline-block">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => void handlePrimaryClick()}
        disabled={busy}
        aria-expanded={open}
        aria-haspopup="menu"
        className={cn('btn btn-secondary text-xs', className)}
        aria-label={label ?? t('shareSave')}
      >
        {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <Share2 className="h-3.5 w-3.5" aria-hidden />}
        <span className="hidden sm:inline">{label ?? t('shareSave')}</span>
      </button>

      {open ? (
        <div
          ref={menuRef}
          role="menu"
          className="glass-surface absolute bottom-full left-1/2 z-40 mb-2 w-64 max-w-[calc(100vw-2rem)] -translate-x-1/2 overflow-y-auto rounded-2xl border border-line p-2 shadow-xl max-h-[50vh] sm:bottom-auto sm:top-full sm:mt-2 sm:mb-0 sm:max-h-[70vh]"
        >
          <span className="sr-only" role="status" aria-live="polite">
            {doneLabel}
          </span>

          {cardUrl ? (
            <div className="mb-2 space-y-1 px-1 pt-1">
              <p className="px-1 text-[10px] font-medium uppercase tracking-wider text-fg-faint">
                {t('cardPreviewTitle')}
              </p>
              <div className="relative aspect-[1200/630] w-full overflow-hidden rounded-xl border border-line bg-panel">
                {!previewLoaded ? (
                  <div className="skeleton-shimmer absolute inset-0" aria-hidden />
                ) : null}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={cardUrl}
                  alt={t('cardPreviewAlt', { title })}
                  onLoad={() => setPreviewLoaded(true)}
                  onError={() => setPreviewLoaded(true)}
                  className={cn(
                    'h-full w-full object-cover transition-opacity',
                    previewLoaded ? 'opacity-100' : 'opacity-0'
                  )}
                />
              </div>
            </div>
          ) : null}

          {cardUrl ? (
            <button type="button" role="menuitem" onClick={() => void handleDownloadPng()} disabled={busy} className={itemClass}>
              {done === 'card' ? <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden /> : <Download className="h-3.5 w-3.5 text-accent" aria-hidden />}
              <span>{done === 'card' ? t('cardSaved') : t('saveCard')}</span>
            </button>
          ) : null}

          <button type="button" role="menuitem" onClick={() => void copy(`${shareText}\n${resolvedUrl()}`, 'quote')} className={itemClass}>
            {done === 'quote' ? <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden /> : <Copy className="h-3.5 w-3.5 text-fg-muted" aria-hidden />}
            <span>{done === 'quote' ? t('copiedQuote') : t('copyQuote')}</span>
          </button>

          <button type="button" role="menuitem" onClick={() => void copy(resolvedUrl(), 'link')} className={itemClass}>
            {done === 'link' ? <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden /> : <Link2 className="h-3.5 w-3.5 text-fg-muted" aria-hidden />}
            <span>{done === 'link' ? t('copiedLink') : t('copyLink')}</span>
          </button>

          {qrUrl ? (
            <>
              <div className="mx-2 my-1.5 border-t border-line" />
              <div className="flex flex-col items-center gap-1.5 pb-1">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={qrUrl} width={160} height={160} alt={t('qrAlt', { title })} className="rounded-lg bg-white" />
                <button type="button" role="menuitem" onClick={handleDownloadQr} className="flex items-center gap-1.5 text-[11px] font-medium text-fg-muted transition-colors hover:text-fg">
                  {done === 'qr' ? <Check className="h-3 w-3 text-emerald-600" aria-hidden /> : <QrCode className="h-3 w-3" aria-hidden />}
                  {done === 'qr' ? t('qrSaved') : t('downloadQr')}
                </button>
              </div>
            </>
          ) : null}

          <div className="mx-2 my-1.5 border-t border-line" />
          <p className={headingClass}>{t('open')}</p>

          {socialTargets.map((target) => (
            <a
              key={target.label}
              role="menuitem"
              href={target.href}
              {...(target.external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
              onClick={() => setOpen(false)}
              className="flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs text-fg-muted transition-colors hover:bg-panel hover:text-fg"
            >
              <span>{target.label}</span>
              {target.external ? <ExternalLink className="h-3 w-3 opacity-60" aria-hidden /> : null}
            </a>
          ))}
        </div>
      ) : null}
    </div>
  );
}
