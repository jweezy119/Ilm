'use client';

import { useEffect, useRef, useState } from 'react';
import { Check, Copy, Download, Loader2, Share2, ExternalLink, QrCode } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useQrCode } from '@/lib/useQrCode';

export interface ShareCardButtonProps {
  /** Path to the dynamic PNG card endpoint, e.g. `/og/passage?key=...` or `/og/ask?q=...`. */
  cardUrl: string;
  /** Filename used when saving the PNG or sharing it as a File. */
  filename: string;
  /** Title passed to Web Share API and social share intents. */
  title: string;
  /** Short quote or summary text accompanying the shared link. */
  shareText: string;
  /** Optional explicit share URL (defaults to current window.location.href). */
  shareUrl?: string;
  /** Button label, defaults to "Share & Save". */
  label?: string;
  className?: string;
}

/**
 * Frictionless Share & Save Card control for /passage and /ask.
 *
 * - On mobile / Web Share Level 2 devices: 1 tap opens the native OS share sheet
 *   with the generated PNG card + quote + link attached.
 * - On desktop (or if native share is unavailable): opens a crisp frosted-glass
 *   popover with 1-click Save PNG, Copy Quote & Link, Share on X, and WhatsApp.
 */
export function ShareCardButton({
  cardUrl,
  filename,
  title,
  shareText,
  shareUrl,
  label = 'Share & Save',
  className,
}: ShareCardButtonProps) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [saved, setSaved] = useState(false);
  const [qrSaved, setQrSaved] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  // Only encode while the menu is open: a QR is the one item here that costs
  // real work, and most shares never look at it.
  const qrUrl = useQrCode(open ? resolvedUrl() : '', 240);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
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

  async function fetchCardBlob(): Promise<Blob | null> {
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

    // On touch/mobile devices where Web Share API is available, launch native share directly.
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
        // If user dismissed native share, do nothing; otherwise fall back to menu.
        if (err instanceof Error && err.name === 'AbortError') return;
      }
    }

    setOpen((v) => !v);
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
      setSaved(true);
      setTimeout(() => setSaved(false), 1800);
    } finally {
      setBusy(false);
    }
  }

  async function handleCopyTextAndLink() {
    const url = resolvedUrl();
    try {
      await navigator.clipboard.writeText(`${shareText}\n${url}`);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard unavailable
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
    setQrSaved(true);
    setTimeout(() => setQrSaved(false), 1800);
  }

  const encodedUrl = encodeURIComponent(resolvedUrl());
  const encodedText = encodeURIComponent(shareText);
  const xIntent = `https://twitter.com/intent/tweet?text=${encodedText}&url=${encodedUrl}`;
  const whatsappIntent = `https://wa.me/?text=${encodeURIComponent(`${shareText}\n${resolvedUrl()}`)}`;
  const telegramIntent = `https://t.me/share/url?url=${encodedUrl}&text=${encodedText}`;
  const redditIntent = `https://www.reddit.com/submit?url=${encodedUrl}&title=${encodedText}`;
  // A mailto has no length limit, so the quote travels with the link.
  const emailIntent = `mailto:?subject=${encodeURIComponent(title)}&body=${encodeURIComponent(`${shareText}\n\n${resolvedUrl()}`)}`;

  return (
    <div ref={containerRef} className="relative inline-block">
      <button
        type="button"
        onClick={() => void handlePrimaryClick()}
        disabled={busy}
        aria-expanded={open}
        aria-haspopup="menu"
        className={cn('btn btn-secondary text-xs', className)}
      >
        {busy ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
        ) : (
          <Share2 className="h-3.5 w-3.5" aria-hidden />
        )}
        <span>{label}</span>
      </button>

      {open ? (
        <div
          role="menu"
          className="glass-surface absolute end-0 top-full z-40 mt-2 w-60 rounded-2xl border border-line p-2 shadow-xl"
        >
          <button
            type="button"
            role="menuitem"
            onClick={() => void handleDownloadPng()}
            disabled={busy}
            className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium text-fg transition-colors hover:bg-panel"
          >
            {saved ? (
              <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden />
            ) : (
              <Download className="h-3.5 w-3.5 text-accent" aria-hidden />
            )}
            <span>{saved ? 'Card saved (PNG)' : 'Save shareable card (PNG)'}</span>
          </button>

          <button
            type="button"
            role="menuitem"
            onClick={() => void handleCopyTextAndLink()}
            className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium text-fg transition-colors hover:bg-panel"
          >
            {copied ? (
              <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden />
            ) : (
              <Copy className="h-3.5 w-3.5 text-fg-muted" aria-hidden />
            )}
            <span>{copied ? 'Copied quote & link' : 'Copy quote & link'}</span>
          </button>

          {qrUrl ? (
            <div className="mt-1 flex flex-col items-center gap-1.5 border-t border-line pt-2">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={qrUrl} width={160} height={160} alt={`QR code for ${title}`} className="rounded-lg bg-white" />
              <button
                type="button"
                role="menuitem"
                onClick={handleDownloadQr}
                className="flex items-center gap-1.5 text-[11px] font-medium text-fg-muted transition-colors hover:text-fg"
              >
                {qrSaved ? <Check className="h-3 w-3 text-emerald-600 dark:text-emerald-400" aria-hidden /> : <QrCode className="h-3 w-3" aria-hidden />}
                {qrSaved ? 'QR saved (PNG)' : 'Download QR PNG'}
              </button>
            </div>
          ) : null}

          <div className="my-1.5 border-t border-line" />

          <a
            role="menuitem"
            href={xIntent}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => setOpen(false)}
            className="flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs text-fg-muted transition-colors hover:bg-panel hover:text-fg"
          >
            <span>Share on X / Twitter</span>
            <ExternalLink className="h-3 w-3 opacity-60" aria-hidden />
          </a>

          <a
            role="menuitem"
            href={whatsappIntent}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => setOpen(false)}
            className="flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs text-fg-muted transition-colors hover:bg-panel hover:text-fg"
          >
            <span>Share on WhatsApp</span>
            <ExternalLink className="h-3 w-3 opacity-60" aria-hidden />
          </a>

          <a
            role="menuitem"
            href={telegramIntent}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => setOpen(false)}
            className="flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs text-fg-muted transition-colors hover:bg-panel hover:text-fg"
          >
            <span>Share on Telegram</span>
            <ExternalLink className="h-3 w-3 opacity-60" aria-hidden />
          </a>

          <a
            role="menuitem"
            href={redditIntent}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => setOpen(false)}
            className="flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs text-fg-muted transition-colors hover:bg-panel hover:text-fg"
          >
            <span>Share on Reddit</span>
            <ExternalLink className="h-3 w-3 opacity-60" aria-hidden />
          </a>

          <a
            role="menuitem"
            href={emailIntent}
            onClick={() => setOpen(false)}
            className="flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs text-fg-muted transition-colors hover:bg-panel hover:text-fg"
          >
            <span>Share by email</span>
            <ExternalLink className="h-3 w-3 opacity-60" aria-hidden />
          </a>
        </div>
      ) : null}
    </div>
  );
}
