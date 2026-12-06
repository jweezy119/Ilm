'use client';

import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Check, Code2, Copy } from 'lucide-react';

/**
 * Copy-paste iframe snippets for a teacher or blogger.
 *
 * The origin is read after mount so a local or preview deployment produces a
 * snippet pointing at itself rather than at production.
 */
export function EmbedButton({ passageKey }: { passageKey: string }) {
  const t = useTranslations('embed');
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const [origin, setOrigin] = useState('https://ilm.pabandi.com');
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setOrigin(window.location.origin);
  }, []);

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

  const path = passageKey.split(':').map(encodeURIComponent).join('/');
  const frame = (src: string, height: number, title: string) =>
    `<iframe src="${src}" width="100%" height="${height}" style="border:1px solid #e5e5e5;border-radius:12px" loading="lazy" title="${title}"></iframe>`;

  const snippets = [
    { id: 'passage', label: t('thisPassage'), code: frame(`${origin}/embed/passage/${path}`, 320, 'Ilm passage') },
    { id: 'search', label: t('searchWidget'), code: frame(`${origin}/embed/search?q=mercy`, 480, 'Ilm search') },
    { id: 'weigh', label: t('weighWidget'), code: frame(`${origin}/embed/weigh?input=Mercy%20is%20required`, 480, 'Ilm weighing') },
  ];

  const copy = async (id: string, code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(id);
      setTimeout(() => setCopied(null), 1800);
    } catch {
      // Clipboard unavailable.
    }
  };

  return (
    <div ref={containerRef} className="relative inline-block">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-haspopup="menu"
        className="btn btn-secondary"
      >
        <Code2 className="h-4 w-4" aria-hidden />
        {t('label')}
      </button>

      {open ? (
        <div
          role="menu"
          className="glass-surface absolute end-0 top-full z-40 mt-2 w-[24rem] max-w-[calc(100vw-2rem)] rounded-2xl border border-line p-2 shadow-xl"
        >
          <p className="px-2 pb-1 pt-1 text-[11px] text-fg-faint">
            {t('hint')}
          </p>
          {snippets.map((snippet) => (
            <div key={snippet.id} className="px-1 py-1.5">
              <div className="mb-1 flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-fg-muted">{snippet.label}</span>
                <button
                  type="button"
                  onClick={() => void copy(snippet.id, snippet.code)}
                  className="inline-flex items-center gap-1 rounded-md border border-line px-1.5 py-0.5 text-[10px] font-medium text-fg-muted transition-colors hover:text-fg"
                >
                  {copied === snippet.id ? <Check className="h-3 w-3 text-emerald-600" aria-hidden /> : <Copy className="h-3 w-3" aria-hidden />}
                  {copied === snippet.id ? t('copied') : t('copy')}
                </button>
              </div>
              <pre className="max-h-24 overflow-auto whitespace-pre-wrap break-all rounded-lg border border-line bg-bg p-2 font-mono text-[10px] leading-relaxed text-fg-muted">
                {snippet.code}
              </pre>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
