'use client';

import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Check, Copy, Download, FileAudio, Image as ImageIcon, Loader2, Share2 } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface MediaShareButtonProps {
  /** Verbatim text to speak. The TTS route accepts at most 500 characters. */
  audioText: string;
  lang?: string;
  /** Vertical 1080x1920 card endpoint. */
  storyUrl: string;
  filenameBase: string;
  title: string;
  /** Citation line used as the share caption and clipboard text. */
  caption: string;
  className?: string;
}

type Kind = 'audio' | 'story' | 'copy';

/**
 * Share a passage as media rather than a link: an MP3 of the verse and a
 * vertical story card, both downloadable or handed to the OS share sheet.
 *
 * Everything is fetched from same-origin endpoints, so no third party sees the
 * passage and nothing is uploaded anywhere.
 */
export function MediaShareButton({
  audioText,
  lang = 'en',
  storyUrl,
  filenameBase,
  title,
  caption,
  className,
}: MediaShareButtonProps) {
  const t = useTranslations('share');
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<Kind | null>(null);
  const [done, setDone] = useState<Kind | null>(null);
  const [failed, setFailed] = useState<Kind | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) setOpen(false);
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

  // The TTS route refuses anything longer, and a half-spoken verse is worse
  // than an honest disabled control.
  const audioUrl =
    audioText.trim().length > 0 && audioText.length <= 500
      ? `/api/tts?text=${encodeURIComponent(audioText)}&lang=${encodeURIComponent(lang)}`
      : null;

  const flash = (kind: Kind) => {
    setDone(kind);
    setTimeout(() => setDone(null), 1800);
  };

  const save = (blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  };

  const target = (kind: Kind) => (kind === 'audio' ? audioUrl : storyUrl);

  const fetchBlob = async (url: string): Promise<Blob> => {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.blob();
  };

  const fileFor = (kind: Kind, blob: Blob): { file: File; filename: string } => {
    const filename = `${filenameBase}-${kind === 'audio' ? 'audio.mp3' : 'story.png'}`;
    const type = kind === 'audio' ? 'audio/mpeg' : 'image/png';
    return { file: new File([blob], filename, { type }), filename };
  };

  const share = async (kind: Kind) => {
    const url = target(kind);
    if (!url || busy) return;
    setBusy(kind);
    setFailed(null);
    try {
      const blob = await fetchBlob(url);
      const { file, filename } = fileFor(kind, blob);
      const canShareFiles =
        typeof navigator.share === 'function' &&
        typeof navigator.canShare === 'function' &&
        navigator.canShare({ files: [file] });

      if (canShareFiles) {
        await navigator.share({ files: [file], title, text: caption });
      } else {
        save(blob, filename);
      }
      flash(kind);
    } catch (error) {
      if ((error as Error).name !== 'AbortError') setFailed(kind);
    } finally {
      setBusy(null);
    }
  };

  const download = async (kind: Kind) => {
    const url = target(kind);
    if (!url || busy) return;
    setBusy(kind);
    setFailed(null);
    try {
      const blob = await fetchBlob(url);
      const { filename } = fileFor(kind, blob);
      save(blob, filename);
      flash(kind);
    } catch {
      setFailed(kind);
    } finally {
      setBusy(null);
    }
  };

  const copyCitation = async () => {
    try {
      await navigator.clipboard.writeText(`${caption}\n${window.location.href}`);
      flash('copy');
    } catch {
      setFailed('copy');
    }
  };

  const rowClass =
    'flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-line px-2 py-2 text-[11px] font-medium text-fg transition-colors hover:bg-panel disabled:opacity-40';

  return (
    <div ref={containerRef} className="relative inline-block">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-haspopup="menu"
        className={cn('btn btn-secondary', className)}
      >
        <Share2 className="h-4 w-4" aria-hidden />
        {t('media')}
      </button>

      {open ? (
        <div
          role="menu"
          className="glass-surface absolute end-0 top-full z-40 mt-2 w-64 rounded-2xl border border-line p-2 shadow-xl"
        >
          <p className="px-3 pb-1 pt-1 text-[11px] font-medium uppercase tracking-wider text-fg-faint">{t('audio')}</p>
          <div className="flex gap-1.5 px-1">
            <button type="button" role="menuitem" onClick={() => void share('audio')} disabled={!audioUrl || busy !== null} className={rowClass}>
              {busy === 'audio' ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : done === 'audio' ? <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden /> : <FileAudio className="h-3.5 w-3.5" aria-hidden />}
              {t('open')}
            </button>
            <button type="button" role="menuitem" onClick={() => void download('audio')} disabled={!audioUrl || busy !== null} className={rowClass}>
              <Download className="h-3.5 w-3.5" aria-hidden />
              {t('downloadMp3')}
            </button>
          </div>
          {!audioUrl ? (
            <p className="px-3 pt-1 text-[11px] text-fg-faint">{t('audioTooLong')}</p>
          ) : null}

          <p className="px-3 pb-1 pt-2.5 text-[11px] font-medium uppercase tracking-wider text-fg-faint">{t('storyCard')}</p>
          <div className="flex gap-1.5 px-1">
            <button type="button" role="menuitem" onClick={() => void share('story')} disabled={busy !== null} className={rowClass}>
              {busy === 'story' ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : done === 'story' ? <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden /> : <ImageIcon className="h-3.5 w-3.5" aria-hidden />}
              {t('open')}
            </button>
            <button type="button" role="menuitem" onClick={() => void download('story')} disabled={busy !== null} className={rowClass}>
              <Download className="h-3.5 w-3.5" aria-hidden />
              {t('downloadPng')}
            </button>
          </div>

          <div className="my-1.5 border-t border-line" />
          <button
            type="button"
            role="menuitem"
            onClick={() => void copyCitation()}
            className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium text-fg transition-colors hover:bg-panel"
          >
            {done === 'copy' ? <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden /> : <Copy className="h-3.5 w-3.5 text-fg-muted" aria-hidden />}
            {done === 'copy' ? t('copiedCitation') : t('copyCitation')}
          </button>

          {failed ? (
            <p className="px-3 pt-1 text-[11px] text-amber-700 dark:text-amber-300">
              {t('prepareFailed')}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
