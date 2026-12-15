'use client';

import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Check, Code2, Copy, Download, FileAudio, Image as ImageIcon, Loader2, Share2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { nextMenuIndex, trapTabIndex } from '@/lib/menu-nav';
import { getSiteOrigin } from '@/lib/site';

export interface ExportMenuProps {
  /** Verbatim text to speak. The TTS route accepts at most 500 characters. */
  audioText?: string;
  lang?: string;
  /** Vertical card endpoint. Omit it on pages with no card. */
  storyUrl?: string;
  /** Enables the embed snippets when present. */
  passageKey?: string;
  filenameBase: string;
  title: string;
  /** Citation line used as the share caption and clipboard text. */
  caption: string;
  className?: string;
}

/**
 * One menu for everything that leaves the page as a file or a snippet.
 *
 * Audio, story card and iframe code used to be two popovers beside the share
 * button, which made the passage header six controls wide on a phone. They are
 * the same kind of action (take this verse elsewhere), so they share one menu.
 */
export function ExportMenu({
  audioText,
  lang = 'en',
  storyUrl,
  passageKey,
  filenameBase,
  title,
  caption,
  className,
}: ExportMenuProps) {
  const t = useTranslations('share');
  const te = useTranslations('embed');

  const [open, setOpen] = useState(false);
  const [origin, setOrigin] = useState(getSiteOrigin());
  const [searchQuery, setSearchQuery] = useState('mercy');
  const [weighInput, setWeighInput] = useState('Mercy is required');
  const [busy, setBusy] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setOrigin(window.location.origin);
  }, []);

  useEffect(() => {
    if (!open) return;
    menuRef.current?.querySelector<HTMLElement>('button, a, input')?.focus();

    const onPointerDown = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.focus();
        return;
      }

      const items = [...(menuRef.current?.querySelectorAll<HTMLElement>('button, a, input') ?? [])].filter(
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

  const audioUrl =
    audioText && audioText.trim().length > 0 && audioText.length <= 500
      ? `/api/tts?text=${encodeURIComponent(audioText)}&lang=${encodeURIComponent(lang)}`
      : null;

  const flash = (key: string) => {
    setDone(key);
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

  const fetchBlob = async (url: string): Promise<Blob> => {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.blob();
  };

  const target = (kind: 'audio' | 'story') => (kind === 'audio' ? audioUrl : storyUrl) ?? null;

  const share = async (kind: 'audio' | 'story') => {
    const url = target(kind);
    if (!url || busy) return;
    setBusy(kind);
    setFailed(false);
    try {
      const blob = await fetchBlob(url);
      const type = kind === 'audio' ? 'audio/mpeg' : 'image/png';
      const filename = `${filenameBase}-${kind === 'audio' ? 'audio.mp3' : 'story.png'}`;
      const file = new File([blob], filename, { type });

      if (
        typeof navigator.share === 'function' &&
        typeof navigator.canShare === 'function' &&
        navigator.canShare({ files: [file] })
      ) {
        await navigator.share({ files: [file], title, text: caption });
      } else {
        save(blob, filename);
      }
      flash(kind);
    } catch (error) {
      if ((error as Error).name !== 'AbortError') setFailed(true);
    } finally {
      setBusy(null);
    }
  };

  const download = async (kind: 'audio' | 'story') => {
    const url = target(kind);
    if (!url || busy) return;
    setBusy(kind);
    setFailed(false);
    try {
      const blob = await fetchBlob(url);
      save(blob, `${filenameBase}-${kind === 'audio' ? 'audio.mp3' : 'story.png'}`);
      flash(kind);
    } catch {
      setFailed(true);
    } finally {
      setBusy(null);
    }
  };

  const copy = async (value: string, key: string) => {
    try {
      await navigator.clipboard.writeText(value);
      flash(key);
    } catch {
      setFailed(true);
    }
  };

  const path = passageKey?.split(':').map(encodeURIComponent).join('/');
  const frame = (src: string, height: number, frameTitle: string) =>
    `<iframe src="${src}" width="100%" height="${height}" style="border:1px solid #e5e5e5;border-radius:12px" loading="lazy" title="${frameTitle}"></iframe>`;

  const snippetField =
    'mb-1 h-7 w-full rounded-md border border-line bg-bg px-2 text-[11px] text-fg outline-none focus:border-accent';

  const snippets = passageKey
    ? [
        { id: 'passage', label: te('thisPassage'), code: frame(`${origin}/embed/passage/${path}`, 320, 'Ilm passage'), control: null },
        {
          id: 'search',
          label: te('searchWidget'),
          code: frame(`${origin}/embed/search?q=${encodeURIComponent(searchQuery || 'mercy')}`, 480, 'Ilm search'),
          control: (
            <input
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder="Search query"
              aria-label="Search query"
              className={snippetField}
            />
          ),
        },
        {
          id: 'weigh',
          label: te('weighWidget'),
          code: frame(`${origin}/embed/weigh?input=${encodeURIComponent(weighInput || 'Mercy is required')}`, 480, 'Ilm weighing'),
          control: (
            <input
              value={weighInput}
              onChange={(event) => setWeighInput(event.target.value)}
              placeholder="Claim or question"
              aria-label="Claim or question"
              className={snippetField}
            />
          ),
        },
      ]
    : [];

  // Announced to screen readers when a file is prepared or a snippet copied.
  const doneLabel =
    done === 'citation'
      ? t('copiedCitation')
      : done === 'audio' || done === 'story'
        ? t('ready')
        : done
          ? te('copied')
          : '';

  const rowClass =
    'flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-line px-2 py-2 text-[11px] font-medium text-fg transition-colors hover:bg-panel disabled:opacity-40';
  const headingClass = 'px-1 pb-1 pt-1 text-[11px] font-medium uppercase tracking-wider text-fg-faint';

  return (
    <div ref={containerRef} className="relative inline-block">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-haspopup="menu"
        className={cn('btn btn-secondary', className)}
      >
        <Share2 className="h-4 w-4" aria-hidden />
        {t('export')}
      </button>

      {open ? (
        <div
          ref={menuRef}
          /*
           * A dialog, not a menu: it holds text inputs for the embed snippets,
           * and a menu may only contain menu items.
           */
          role="dialog"
          aria-label={t('export')}
          className="glass-surface absolute end-0 top-full z-40 mt-2 max-h-[75vh] w-72 overflow-y-auto rounded-2xl border border-line p-2 shadow-xl"
        >
          <span className="sr-only" role="status" aria-live="polite">
            {doneLabel}
          </span>

          <p className={headingClass}>{t('audio')}</p>
          <div className="flex gap-1.5 px-1">
            <button type="button" onClick={() => void share('audio')} disabled={!audioUrl || busy !== null} className={rowClass}>
              {busy === 'audio' ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : done === 'audio' ? <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden /> : <FileAudio className="h-3.5 w-3.5" aria-hidden />}
              {t('open')}
            </button>
            <button type="button" onClick={() => void download('audio')} disabled={!audioUrl || busy !== null} className={rowClass}>
              <Download className="h-3.5 w-3.5" aria-hidden />
              {t('downloadMp3')}
            </button>
          </div>
          {!audioUrl ? <p className="px-1 pt-1 text-[11px] text-fg-faint">{t('audioTooLong')}</p> : null}

          {storyUrl ? (
            <>
              <p className="px-1 pb-1 pt-2.5 text-[11px] font-medium uppercase tracking-wider text-fg-faint">{t('storyCard')}</p>
              <div className="flex gap-1.5 px-1">
                <button type="button" onClick={() => void share('story')} disabled={busy !== null} className={rowClass}>
                  {busy === 'story' ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : done === 'story' ? <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden /> : <ImageIcon className="h-3.5 w-3.5" aria-hidden />}
                  {t('open')}
                </button>
                <button type="button" onClick={() => void download('story')} disabled={busy !== null} className={rowClass}>
                  <Download className="h-3.5 w-3.5" aria-hidden />
                  {t('downloadPng')}
                </button>
              </div>
            </>
          ) : null}

          {snippets.length > 0 ? (
            <>
              <div className="mx-2 my-1.5 border-t border-line" />
              <p className={headingClass}>{te('label')}</p>
              <p className="px-1 pb-1 text-[11px] text-fg-faint">{te('hint')}</p>
              {snippets.map((snippet) => (
                <div key={snippet.id} className="px-1 py-1">
                  <div className="mb-1 flex items-center justify-between gap-2">
                    <span className="text-[11px] font-medium text-fg-muted">{snippet.label}</span>
                    <button
                      type="button"
                      onClick={() => void copy(snippet.code, snippet.id)}
                      className="inline-flex items-center gap-1 rounded-md border border-line px-1.5 py-0.5 text-[10px] font-medium text-fg-muted transition-colors hover:text-fg"
                    >
                      {done === snippet.id ? <Check className="h-3 w-3 text-emerald-600" aria-hidden /> : <Copy className="h-3 w-3" aria-hidden />}
                      {done === snippet.id ? te('copied') : te('copy')}
                    </button>
                  </div>
                  {snippet.control}
                  <pre className="max-h-24 overflow-auto whitespace-pre-wrap break-all rounded-lg border border-line bg-bg p-2 font-mono text-[10px] leading-relaxed text-fg-muted">
                    {snippet.code}
                  </pre>
                </div>
              ))}
            </>
          ) : null}

          <div className="mx-2 my-1.5 border-t border-line" />
          <button
            type="button"
           
            onClick={() => void copy(`${caption}\n${window.location.href}`, 'citation')}
            className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium text-fg transition-colors hover:bg-panel"
          >
            {done === 'citation' ? <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden /> : <Code2 className="h-3.5 w-3.5 text-fg-muted" aria-hidden />}
            {done === 'citation' ? t('copiedCitation') : t('copyCitation')}
          </button>

          {failed ? (
            <p className="px-2 pt-1 text-[11px] text-amber-700 dark:text-amber-300">{t('prepareFailed')}</p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
