'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, BookOpen, Compass, Route, Search, Sparkles, User, X } from 'lucide-react';
import { useRouter } from '@/i18n/navigation';
import { buildQuickJumpItems, type QuickJumpItem } from '@/lib/quick-jump';
import { cn } from '@/lib/utils';

const KIND_ICON: Record<QuickJumpItem['kind'], typeof Search> = {
  passage: BookOpen,
  figure: User,
  ask: Sparkles,
  search: Search,
  page: Compass,
  journey: Route,
};

/**
 * Frosted glass Quick-Jump Palette (`Cmd+K` / `Ctrl+K` or header trigger).
 * Jump directly to any verse ("Quran 2:255", "Gita 2:47", "John 3:16"),
 * shared figure, Cross-Examine query, or page in one keystroke.
 */
export function QuickJumpModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);

  const items = useMemo(() => buildQuickJumpItems(query), [query]);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setActiveIdx(0);
    const id = requestAnimationFrame(() => inputRef.current?.focus());
    return () => cancelAnimationFrame(id);
  }, [open]);

  useEffect(() => {
    setActiveIdx(0);
  }, [query]);

  if (!open) return null;

  function select(item: QuickJumpItem) {
    onClose();
    router.push(item.href);
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/40 px-4 pt-[12vh] backdrop-blur-xs"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Quick Jump"
    >
      <div
        className="glass-surface animate-fade-up w-full max-w-lg overflow-hidden rounded-2xl border border-line shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2.5 border-b border-line px-4 py-3">
          <Search className="h-4 w-4 shrink-0 text-fg-faint" aria-hidden />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                onClose();
              } else if (e.key === 'ArrowDown') {
                e.preventDefault();
                setActiveIdx((i) => (items.length ? (i + 1) % items.length : 0));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setActiveIdx((i) => (items.length ? (i - 1 + items.length) % items.length : 0));
              } else if (e.key === 'Enter' && items[activeIdx]) {
                e.preventDefault();
                select(items[activeIdx]);
              }
            }}
            placeholder="Jump to Quran 2:255, Gita 2:47, Abraham, or ask anything…"
            className="min-w-0 flex-1 bg-transparent text-sm text-fg outline-none placeholder:text-fg-faint"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close quick jump"
            className="grid h-7 w-7 place-items-center rounded-lg text-fg-faint hover:bg-panel hover:text-fg"
          >
            <X className="h-4 w-4" aria-hidden />
          </button>
        </div>

        <ul className="max-h-[55vh] overflow-y-auto p-2" role="listbox">
          {items.map((item, idx) => {
            const Icon = KIND_ICON[item.kind];
            const active = idx === activeIdx;
            return (
              <li key={item.id} role="option" aria-selected={active}>
                <button
                  type="button"
                  onMouseEnter={() => setActiveIdx(idx)}
                  onClick={() => select(item)}
                  className={cn(
                    'flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-start transition-colors',
                    active ? 'bg-accent-soft/80 text-fg' : 'text-fg-muted hover:bg-panel/60'
                  )}
                >
                  <Icon className={cn('h-4 w-4 shrink-0', active ? 'text-accent' : 'text-fg-faint')} aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-fg">{item.title}</span>
                    <span className="block truncate text-xs text-fg-faint">{item.subtitle}</span>
                  </span>
                  <ArrowRight className="h-3.5 w-3.5 shrink-0 text-fg-faint" aria-hidden />
                </button>
              </li>
            );
          })}
        </ul>

        <div className="flex items-center justify-between border-t border-line px-4 py-2 text-[11px] text-fg-faint">
          <span>↑↓ navigate · Enter open · Esc close</span>
          <span className="font-mono">⌘K</span>
        </div>
      </div>
    </div>
  );
}
