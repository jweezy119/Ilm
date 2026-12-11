'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Clock,
  Compass,
  Route,
  Search,
  Sparkles,
  Terminal,
  User,
  X,
} from 'lucide-react';
import { useRouter } from '@/i18n/navigation';
import {
  buildQuickJumpSections,
  getShortcutLabel,
  SECTION_CAP_DEFAULT,
  type QuickJumpItem,
  type QuickJumpSectionId,
} from '@/lib/quick-jump';
import { useSearchStore } from '@/store';
import { cn } from '@/lib/utils';

const KIND_ICON: Record<QuickJumpItem['kind'], typeof Search> = {
  passage: BookOpen,
  figure: User,
  ask: Sparkles,
  search: Search,
  page: Compass,
  journey: Route,
  command: Terminal,
  recent: Clock,
};

type SectionLabelKey =
  | 'sectionCommand'
  | 'sectionCitation'
  | 'sectionRecent'
  | 'sectionActions'
  | 'sectionFigures'
  | 'sectionPages'
  | 'sectionJourneys';

const SECTION_LABEL_KEY: Record<QuickJumpSectionId, SectionLabelKey> = {
  command: 'sectionCommand',
  citation: 'sectionCitation',
  recent: 'sectionRecent',
  actions: 'sectionActions',
  figures: 'sectionFigures',
  pages: 'sectionPages',
  journeys: 'sectionJourneys',
};

/**
 * Command Palette (`⌘K` on macOS, `Ctrl+K` on Windows/Linux).
 *
 * Parses scripture references (including abbreviations, partial chapters, and
 * Arabic/Hebrew refs), `> deep-read` / `> verify` / `> weigh` commands, recent
 * searches, shared figures, and pages. Fully keyboard-navigable, ARIA-labeled,
 * RTL-native for Arabic & Hebrew, and section-capped (5 + inline expand).
 */
export function QuickJumpModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const router = useRouter();
  const locale = useLocale();
  const t = useTranslations('palette');
  const recent = useSearchStore((s) => s.recent);
  const isRtl = locale === 'ar' || locale === 'he';
  const listboxId = useId();
  const inputRef = useRef<HTMLInputElement>(null);

  const [query, setQuery] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);
  const [expandedSections, setExpandedSections] = useState<Record<string, boolean>>({});
  const [shortcut, setShortcut] = useState<'⌘K' | 'Ctrl+K'>('Ctrl+K');

  useEffect(() => {
    setShortcut(getShortcutLabel());
  }, []);

  const sections = useMemo(() => buildQuickJumpSections(query, recent), [query, recent]);

  const visibleRows = useMemo(() => {
    const flat: QuickJumpItem[] = [];
    for (const sec of sections) {
      const cap = expandedSections[sec.id] ? sec.items.length : SECTION_CAP_DEFAULT;
      for (const item of sec.items.slice(0, cap)) {
        flat.push(item);
      }
    }
    return flat;
  }, [sections, expandedSections]);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setActiveIdx(0);
    setExpandedSections({});
    const id = requestAnimationFrame(() => inputRef.current?.focus());
    return () => cancelAnimationFrame(id);
  }, [open]);

  useEffect(() => {
    setActiveIdx(0);
    setExpandedSections({});
  }, [query]);

  if (!open) return null;

  function select(item: QuickJumpItem) {
    onClose();
    router.push(item.href);
  }

  const activeItem = visibleRows[activeIdx];
  const DirectionArrow = isRtl ? ArrowLeft : ArrowRight;

  // Map item id -> flat index for keyboard highlight & aria-activedescendant
  const flatIndexById = new Map<string, number>();
  visibleRows.forEach((item, idx) => flatIndexById.set(item.id, idx));

  return (
    <div
      dir={isRtl ? 'rtl' : 'ltr'}
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/40 px-4 pt-16 backdrop-blur-xs sm:pt-24"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={t('dialogLabel')}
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
            dir="auto"
            role="combobox"
            aria-expanded="true"
            aria-controls={listboxId}
            aria-autocomplete="list"
            aria-activedescendant={activeItem ? `qj-opt-${activeItem.id}` : undefined}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                onClose();
              } else if (e.key === 'ArrowDown') {
                e.preventDefault();
                setActiveIdx((i) => (visibleRows.length ? (i + 1) % visibleRows.length : 0));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setActiveIdx((i) => (visibleRows.length ? (i - 1 + visibleRows.length) % visibleRows.length : 0));
              } else if (e.key === 'Enter' && visibleRows[activeIdx]) {
                e.preventDefault();
                select(visibleRows[activeIdx]);
              }
            }}
            placeholder={t('placeholder')}
            className="min-w-0 flex-1 bg-transparent text-sm text-fg outline-none placeholder:text-fg-faint"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label={t('closeLabel')}
            className="grid h-7 w-7 place-items-center rounded-lg text-fg-faint hover:bg-panel hover:text-fg"
          >
            <X className="h-4 w-4" aria-hidden />
          </button>
        </div>

        <div id={listboxId} role="listbox" aria-label={t('resultsLabel')} className="max-h-96 overflow-y-auto p-2">
          {sections.length === 0 ? (
            <p className="px-3 py-6 text-center text-xs text-fg-faint">{t('empty')}</p>
          ) : (
            sections.map((section) => {
              const isExpanded = Boolean(expandedSections[section.id]);
              const shown = isExpanded ? section.items : section.items.slice(0, SECTION_CAP_DEFAULT);
              const remaining = section.items.length - shown.length;

              return (
                <div key={section.id} role="group" aria-label={t(SECTION_LABEL_KEY[section.id])} className="mb-2 last:mb-0">
                  <div className="px-3 py-1 text-xs font-semibold uppercase tracking-wider text-fg-faint">
                    {t(SECTION_LABEL_KEY[section.id])}
                  </div>
                  <ul className="space-y-0.5">
                    {shown.map((item) => {
                      const flatIdx = flatIndexById.get(item.id) ?? 0;
                      const Icon = KIND_ICON[item.kind];
                      const active = flatIdx === activeIdx;
                      return (
                        <li
                          key={item.id}
                          id={`qj-opt-${item.id}`}
                          role="option"
                          aria-selected={active}
                        >
                          <button
                            type="button"
                            onMouseEnter={() => setActiveIdx(flatIdx)}
                            onClick={() => select(item)}
                            className={cn(
                              'flex w-full items-center gap-3 rounded-xl px-3 py-2 text-start transition-colors',
                              active ? 'bg-accent-soft text-fg' : 'text-fg-muted hover:bg-panel'
                            )}
                          >
                            <Icon
                              className={cn('h-4 w-4 shrink-0', active ? 'text-accent' : 'text-fg-faint')}
                              aria-hidden
                            />
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-sm font-medium text-fg" dir="auto">
                                {item.title}
                              </span>
                              <span className="block truncate text-xs text-fg-faint" dir="auto">
                                {item.subtitle}
                              </span>
                            </span>
                            <DirectionArrow className="h-3.5 w-3.5 shrink-0 text-fg-faint" aria-hidden />
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                  {remaining > 0 ? (
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedSections((prev) => ({ ...prev, [section.id]: true }))
                      }
                      className="mt-1 w-full rounded-lg px-3 py-1.5 text-start text-xs font-medium text-accent transition-colors hover:bg-accent-soft"
                    >
                      {t('moreInSection', { count: remaining })}
                    </button>
                  ) : null}
                </div>
              );
            })
          )}
        </div>

        <div className="flex items-center justify-between border-t border-line px-4 py-2 text-xs text-fg-faint">
          <span>{t('footerHints')}</span>
          <kbd className="rounded border border-line bg-bg px-1.5 py-0.5 font-mono text-xs text-fg-muted" dir="ltr">
            {shortcut}
          </kbd>
        </div>
      </div>
    </div>
  );
}
