'use client';

import { useLocale, useTranslations } from 'next-intl';
import { Link, usePathname, usePathname as useLocalizedPathname, useRouter } from '@/i18n/navigation';
import {
  BookOpen,
  Sun,
  Moon,
  Sparkles,
  Settings,
  Search,
  PanelLeftClose,
  PanelLeftOpen,
  Activity,
  Heart,
  Plus,
  Languages,
  Bookmark,
  Route,
  Scale,
  FileCheck2,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import { routing, LOCALE_NAMES } from '@/i18n/routing';
import { useMediaQuery, DESKTOP_QUERY } from '@/lib/useMediaQuery';
import dynamic from 'next/dynamic';
import Image from 'next/image';
import { useEffect, useRef, useState } from 'react';
import { useTheme } from './ThemeProvider';
import { getShortcutLabel } from '@/lib/shortcut';
import { useUiStore, useComparisonStore, useSearchStore } from '@/store';

const QuickJumpModal = dynamic(
  () => import('./QuickJumpModal').then((m) => m.QuickJumpModal),
  { ssr: false }
);

/**
 * Nav items carry a message key, not a label.
 *
 * The label is looked up per locale, so the rail is translated without every page
 * having to pass a translated string into the shell.
 */
/*
 * Three, not eight.
 *
 * The rail listed Search, Read, Journey, Topics, Library, Explore, Compare and
 * Settings. Two of them shared an icon — Journey and Topics both got a Compass —
 * which is the tell that they were never three distinct things to anyone.
 *
 * None of the five removed were peers of Search. They are all facets of the same
 * question, and the search page already carries the first two: topic and theme
 * chips in its Start here disclosure. So /topics and /explore
 * were duplicate destinations for anyone arriving fresh, reached by a second path
 * to a place they were already standing.
 *
 * Compare needed no nav entry either. It is reached by the link on every relation
 * row, which goes straight to a shareable pair, and by the tray that appears as
 * soon as a passage is picked. It was a destination you had to already be
 * holding something for.
 *
 * Journey is meaningful relative to a passage, and the passage page has one.
 *
 * The routes all still work — they are unlinked, not deleted, so a bookmark keeps
 * working. Settings moves to the footer beside the language switcher and the API
 * status, which is where a destination belongs when it is not something you browse.
 */
const NAV = [
  { href: '/', key: 'search', icon: Search },
  { href: '/savant', key: 'deepRead', icon: Sparkles },
  { href: '/weigh', key: 'weigh', icon: Scale },
  { href: '/verify', key: 'verify', icon: FileCheck2 },
  { href: '/read', key: 'read', icon: BookOpen },
  { href: '/library', key: 'library', icon: Bookmark },
  { href: '/journeys', key: 'journeys', icon: Route },
] as const;

/**
 * Compact horizontal pill carousel for primary navigation.
 *
 * Replaces a tall vertical stack in the expanded rail (freeing space for Recent
 * searches) and powers a 1-tap quick-strip on mobile without opening the drawer.
 * Supports snap scrolling, mouse-wheel horizontal glide, RTL-aware chevrons,
 * and automatic centering of the active route.
 */
function NavCarousel({
  pathname,
  onNavigate,
  variant = 'rail',
}: {
  pathname: string;
  onNavigate: (href: string) => void;
  variant?: 'rail' | 'mobile-bar';
}) {
  const t = useTranslations('nav');
  const locale = useLocale();
  const isRtl = locale === 'ar' || locale === 'he';
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [canPrev, setCanPrev] = useState(false);
  const [canNext, setCanNext] = useState(false);

  const syncScrollState = () => {
    const el = trackRef.current;
    if (!el) return;
    const maxScroll = el.scrollWidth - el.clientWidth;
    if (maxScroll <= 2) {
      setCanPrev(false);
      setCanNext(false);
      return;
    }
    const offset = Math.abs(el.scrollLeft);
    setCanPrev(offset > 4);
    setCanNext(offset < maxScroll - 4);
  };

  useEffect(() => {
    syncScrollState();
    const el = trackRef.current;
    if (!el) return;
    const activeEl = el.querySelector<HTMLElement>('[aria-current="page"]');
    if (activeEl) {
      activeEl.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' });
    }
    const ro = new ResizeObserver(() => syncScrollState());
    ro.observe(el);
    return () => ro.disconnect();
  }, [pathname, locale]);

  const nudge = (direction: -1 | 1) => {
    const el = trackRef.current;
    if (!el) return;
    const delta = (isRtl ? -direction : direction) * 150;
    el.scrollBy({ left: delta, behavior: 'smooth' });
  };

  return (
    <div className="relative flex items-center">
      {canPrev ? (
        <>
          <div
            aria-hidden
            className="pointer-events-none absolute inset-y-0 start-0 z-[5] w-10 bg-gradient-to-e from-bg via-bg/80 to-transparent"
          />
          <button
            type="button"
            onClick={() => nudge(-1)}
            aria-label={t('scrollPrev')}
            className="absolute start-1 z-10 grid h-7 w-7 place-items-center rounded-full border border-line bg-bg/95 text-fg-muted shadow-sm backdrop-blur transition-colors hover:border-accent/50 hover:text-fg"
          >
            {isRtl ? <ChevronRight className="h-3.5 w-3.5" aria-hidden /> : <ChevronLeft className="h-3.5 w-3.5" aria-hidden />}
          </button>
        </>
      ) : null}

      <nav
        ref={trackRef}
        aria-label={t('main')}
        onScroll={syncScrollState}
        onWheel={(event) => {
          const el = trackRef.current;
          if (!el || Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
          if (el.scrollWidth <= el.clientWidth) return;
          event.preventDefault();
          el.scrollBy({ left: isRtl ? -event.deltaY : event.deltaY });
        }}
        className={[
          'flex w-full items-center gap-1.5 overflow-x-auto overscroll-x-contain touch-pan-x snap-x snap-mandatory scroll-smooth [scrollbar-width:none] [&::-webkit-scrollbar]:hidden',
          variant === 'rail' ? 'py-1' : 'px-3 py-1.5 sm:px-8',
          canPrev ? 'ps-9' : '',
          canNext ? 'pe-9' : '',
        ].join(' ')}
      >
        {NAV.map((item) => {
          const active = item.href === '/' ? pathname === '/' : pathname.startsWith(item.href);
          const Icon = item.icon;
          const label = t(item.key);
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? 'page' : undefined}
              onClick={() => onNavigate(item.href)}
              className={[
                'inline-flex min-h-[36px] shrink-0 snap-center items-center gap-1.5 whitespace-nowrap rounded-full border px-3 py-1.5 text-xs font-medium transition-all active:scale-[0.98]',
                active
                  ? 'border-accent/40 bg-accent/12 text-accent shadow-xs'
                  : 'border-line bg-panel text-fg-muted hover:border-accent/35 hover:text-fg',
              ].join(' ')}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden />
              <span>{label}</span>
            </Link>
          );
        })}
      </nav>

      {canNext ? (
        <>
          <div
            aria-hidden
            className="pointer-events-none absolute inset-y-0 end-0 z-[5] w-10 bg-gradient-to-s from-bg via-bg/80 to-transparent"
          />
          <button
            type="button"
            onClick={() => nudge(1)}
            aria-label={t('scrollNext')}
            className="absolute end-1 z-10 grid h-7 w-7 place-items-center rounded-full border border-line bg-bg/95 text-fg-muted shadow-sm backdrop-blur transition-colors hover:border-accent/50 hover:text-fg"
          >
            {isRtl ? <ChevronLeft className="h-3.5 w-3.5" aria-hidden /> : <ChevronRight className="h-3.5 w-3.5" aria-hidden />}
          </button>
        </>
      ) : null}
    </div>
  );
}

/**
 * Language switcher.
 *
 * A `<select>` rather than a menu: three options do not justify a popover, and a
 * native control is keyboard- and screen-reader-correct for free. It navigates
 * rather than swapping a cookie, because the language is part of the URL here and
 * a shared link has to carry it.
 */
function LanguageSwitcher({ collapsed, compact = false }: { collapsed: boolean; compact?: boolean }) {
  const t = useTranslations('language');
  const locale = useLocale();
  const pathname = useLocalizedPathname();
  const router = useRouter();

  const change = (event: React.ChangeEvent<HTMLSelectElement>) => {
    const next = event.target.value as (typeof routing.locales)[number];
    // Same page, new language, same question. A full navigation with
    // window.location.assign dropped the query string, so switching
    // language mid-search cleared the search the reader had just run.
    // next-intl's router takes the locale as an option and keeps the
    // searchParams we pass in the path. Reading them here, in the event
    // handler, avoids useSearchParams in the layout's static render.
    const search = typeof window === 'undefined' ? '' : window.location.search;
    router.push(`${pathname}${search}`, { locale: next });
  };

  if (compact) {
    return (
      <select
        value={locale}
        onChange={change}
        aria-label={t('label')}
        title={t('switchTo', { language: LOCALE_NAMES[locale] })}
        className="h-8 rounded-lg border border-line bg-panel px-1.5 text-xs uppercase text-fg-muted outline-none focus-visible:ring-2 focus-visible:ring-accent"
      >
        {routing.locales.map((l) => (
          <option key={l} value={l} lang={l}>
            {l}
          </option>
        ))}
      </select>
    );
  }

  return (
    <div className={collapsed ? 'grid place-items-center' : ''}>
      <label className="sr-only" htmlFor="ilm-locale">
        {t('label')}
      </label>
      <div className="relative">
        {!collapsed ? (
          <Languages
            className="pointer-events-none absolute inset-y-0 start-2 my-auto h-4 w-4 text-fg-faint"
            aria-hidden
          />
        ) : null}
        <select
          id="ilm-locale"
          value={locale}
          onChange={change}
          className={[
            'h-9 w-full appearance-none rounded-lg border border-line bg-panel text-sm text-fg outline-none',
            'focus-visible:ring-2 focus-visible:ring-accent',
            collapsed ? 'w-9 px-0 text-center text-xs' : 'ps-8 pe-2',
          ].join(' ')}
          title={t('switchTo', { language: LOCALE_NAMES[locale] })}
        >
          {routing.locales.map((l) => (
            <option key={l} value={l} lang={l}>
              {LOCALE_NAMES[l]}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}

/**
 * The application shell: a persistent left rail and one scrolling column.
 *
 * The rail used to be a top bar, which meant that on a page of forty results the
 * only way back to Compare or Settings was to scroll to the top and then across.
 * Keeping navigation fixed is the difference between the app feeling like a
 * document and feeling like a tool.
 *
 * The rail collapses to icons, and on a phone it becomes an overlay, because a
 * fixed column is not affordable at 390px wide.
 */
export function Shell({ children, landing = false }: { children: React.ReactNode; landing?: boolean }) {
  const { resolvedTheme, setTheme } = useTheme();
  // The mark is theme-aware ink, not the old blue tile: it should sit in the
  // same neutral surface as the rest of the chrome in both modes.
  const logoSrc = resolvedTheme === 'dark' ? '/brand/yada-ilm-mark-dark.png' : '/brand/yada-ilm-mark-light.png';
  const t = useTranslations('nav');
  const tb = useTranslations('brand');
  const locale = useLocale();
  // Strip the locale prefix before comparing. usePathname from next-intl already
  // removes it, which is the point of importing it instead of next/navigation.
  const pathname = usePathname();
  // Reading routes give their vertical space back to the text. See the header.
  const scrollAwayHeader = pathname.startsWith('/passage') || pathname.startsWith('/read');
  const stored = useUiStore((s) => s.theme);
  const trayCount = useComparisonStore((s) => s.passageKeys.length);
  const recent = useSearchStore((s) => s.recent);
  const clearRecent = useSearchStore((s) => s.clearRecent);
  const clearSearch = useSearchStore((s) => s.clear);

  // The rail's width is a preference, not layout: it survives navigation, and it
  // survives a reload, which is the whole reason to store it at all.
  const collapsed = useUiStore((s) => s.railCollapsed);
  const toggleCollapsed = useUiStore((s) => s.toggleRail);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [quickJumpOpen, setQuickJumpOpen] = useState(false);
  const [shortcutLabel, setShortcutLabel] = useState<'⌘K' | 'Ctrl+K'>('Ctrl+K');
  const drawerTouchStartX = useRef<number | null>(null);
  const isRtlLocale = locale === 'ar' || locale === 'he';
  // The marks are keyed by script while the locale is en/ar/he. Comparing the
  // two directly never matched, so every script stayed unemphasised; map first.
  const localeScript = locale === 'ar' ? 'arabic' : locale === 'he' ? 'hebrew' : 'latin';

  useEffect(() => {
    setShortcutLabel(getShortcutLabel());
  }, []);

  // Global Cmd/Ctrl+K shortcut for the frosted-glass Quick-Jump Palette.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setQuickJumpOpen((open) => !open);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
  // Above lg the rail is the visible navigation, so it must stay reachable even
  // while the mobile drawer reads as closed. Without this the desktop rail would be
  // inert and the whole app unclickable.
  const isDesktop = useMediaQuery(DESKTOP_QUERY);

  useEffect(() => {
    if (stored !== 'system' && stored !== resolvedTheme) setTheme(stored);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stored]);

  // The drawer is closed by the links themselves rather than by watching the
  // pathname: an effect that calls setState synchronously re-renders the whole
  // shell on every navigation, and the links already know when they are used.

  /*
   * Escape closes it, and focus goes back to the button that opened it.
   *
   * The scrim was the only way out that worked, and a scrim is a pointer: it
   * has no keyboard equivalent, so on a phone with a keyboard attached there was
   * no way to close the drawer once it was open. `inert` above handles the closed
   * case; this handles the open one.
   */
  const hamburgerRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!mobileOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setMobileOpen(false);
      const button = hamburgerRef.current;
      if (button) {
        requestAnimationFrame(() => {
          if (button.isConnected) button.focus();
        });
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [mobileOpen]);

  return (
    <div className="flex min-h-screen bg-bg">
      {/*
          First focusable element on the page. Without it a keyboard user tabs
          through the whole rail — navigation, language, settings — before
          reaching the passage they came for.
      */}
      <a href="#ilm-content" className="skip-link">
        {t('skipToContent')}
      </a>
      {/* The rail. Fixed rather than sticky so the column beside it can scroll
          independently, which is what makes the app feel like an app. */}
      <aside
        // Closed and off-screen, but still full of links. Without this the
        // Search, Read and Library links, the language select and the settings
        // link all stayed in the tab order on a phone, so tabbing walked a menu
        // nobody could see. inert removes them and is supported wherever the app
        // already relies on :focus-visible and the backdrop-filter styles.
        inert={!isDesktop && !mobileOpen ? true : undefined}
        id="ilm-mobile-drawer"
        data-mobile-drawer={mobileOpen ? 'open' : 'closed'}
        onTouchStart={(event) => {
          if (!mobileOpen) return;
          drawerTouchStartX.current = event.touches[0]?.clientX ?? null;
        }}
        onTouchEnd={(event) => {
          const startX = drawerTouchStartX.current;
          drawerTouchStartX.current = null;
          if (!mobileOpen || startX === null) return;
          const endX = event.changedTouches[0]?.clientX ?? startX;
          const deltaX = endX - startX;
          // Swipe toward the start edge closes the drawer (left in LTR, right in RTL).
          if ((!isRtlLocale && deltaX < -60) || (isRtlLocale && deltaX > 60)) {
            setMobileOpen(false);
          }
        }}
        className={[
          'fixed inset-y-0 start-0 z-50 flex shrink-0 flex-col border-e border-line bg-bg pb-[env(safe-area-inset-bottom)] transition-[width,transform] duration-200',
          collapsed ? 'w-[68px]' : 'w-[264px]',
          mobileOpen ? 'translate-x-0 shadow-2xl' : '-translate-x-full lg:translate-x-0',
          // The landing is one calm column; the rail belongs to the workspace
          // views, and the mobile drawer is still available from the header.
          landing ? 'lg:hidden' : '',
        ].join(' ')}
      >
        <div className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto px-3 py-3">
          <Link
            href="/"
            onClick={() => {
              clearSearch();
              setMobileOpen(false);
            }}
            className={['btn btn-secondary justify-start', collapsed ? 'px-0' : ''].join(' ')}
            title={t('newSearch')}
          >
            <Plus className="h-4 w-4 shrink-0" />
            {!collapsed ? t('newSearch') : null}
          </Link>

          {collapsed ? (
            <nav className="mt-1 flex flex-col gap-0.5" aria-label={t('main')}>
              {NAV.map((item) => {
                const active = item.href === '/' ? pathname === '/' : pathname.startsWith(item.href);
                const Icon = item.icon;
                const label = t(item.key);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-current={active ? 'page' : undefined}
                    title={label}
                    onClick={() => {
                      if (item.href === '/') clearSearch();
                      setMobileOpen(false);
                    }}
                    className={`rail-item ${active ? 'rail-item-active' : ''} justify-center px-0`}
                  >
                    <Icon className="h-[18px] w-[18px] shrink-0" />
                  </Link>
                );
              })}
            </nav>
          ) : (
            <div className="mt-1.5">
              <NavCarousel
                pathname={pathname}
                variant="rail"
                onNavigate={(href) => {
                  if (href === '/') clearSearch();
                  setMobileOpen(false);
                }}
              />
            </div>
          )}

          {/* Recent searches. In a chat-shaped tool the recent list is the thing
              people reach for most, and it belongs beside navigation rather than
              in the middle of the results. */}
          {!collapsed && recent.length > 0 ? (
            <div className="mt-5 min-h-0 flex-1">
              <div className="mb-1 flex items-center justify-between px-3">
                <span className="text-[11px] font-medium uppercase tracking-wider text-fg-faint">{t('recent')}</span>
                <button
                  type="button"
                  onClick={clearRecent}
                  className="rounded px-1 text-[11px] text-fg-faint transition-colors hover:text-fg"
                >
                  {t('clear')}
                </button>
              </div>
              <ul className="space-y-0.5">
                {recent.map((term) => (
                  <li key={term}>
                    <Link
                      href={`/?q=${encodeURIComponent(term)}`}
                      onClick={() => setMobileOpen(false)}
                      className="rail-item py-1.5 text-[13px]"
                      title={term}
                    >
                      <span className="truncate">{term}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>

        <div className={`shrink-0 border-t border-line p-3 ${collapsed ? 'flex flex-col items-center gap-1' : ''}`}>
          <div className={collapsed ? '' : 'mb-2'}>
            <LanguageSwitcher collapsed={collapsed} />
          </div>
          <Link
            href="/settings"
            onClick={() => setMobileOpen(false)}
            className={['btn btn-secondary mb-2 w-full justify-start', collapsed ? 'px-0' : ''].join(' ')}
            title={t('settings')}
          >
            <Settings className="h-4 w-4 shrink-0" />
            {!collapsed ? t('settings') : null}
          </Link>
          <Link
            href="/support"
            onClick={() => setMobileOpen(false)}
            className={['btn btn-secondary mb-2 w-full justify-start', collapsed ? 'px-0' : ''].join(' ')}
            title={t('support')}
          >
            <Heart className="h-4 w-4 shrink-0" />
            {!collapsed ? t('support') : null}
          </Link>

          <div className={['flex items-center gap-1', collapsed ? 'flex-col' : 'justify-between'].join(' ')}>
            <a href="/api/health" target="_blank" rel="noreferrer" className="icon-btn" title={t('apiStatus')}>
              <Activity className="h-4 w-4" />
            </a>
            <button
              type="button"
              onClick={() => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')}
              className="icon-btn"
              aria-label={resolvedTheme === 'dark' ? t('switchToLight') : t('switchToDark')}
              title={resolvedTheme === 'dark' ? t('lightTheme') : t('darkTheme')}
            >
              {resolvedTheme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={toggleCollapsed}
              className="icon-btn hidden lg:grid"
              aria-label={collapsed ? t('expandSidebar') : t('collapseSidebar')}
              title={collapsed ? t('expandSidebar') : t('collapseSidebar')}
            >
              {collapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
            </button>
          </div>
        </div>
      </aside>

      {/* Scrim behind the mobile drawer. */}
      {mobileOpen ? (
        <div
          className="fixed inset-0 z-40 bg-black/40 lg:hidden"
          onClick={() => setMobileOpen(false)}
          aria-hidden
        />
      ) : null}

      <div className={`flex min-w-0 flex-1 flex-col pb-[env(safe-area-inset-bottom)] transition-[padding] duration-200 ${landing ? '' : collapsed ? 'lg:ps-[68px]' : 'lg:ps-[264px]'}`}>
        {/*
            The header, and the brand at the end of it.

            The brand sat at the top of the rail, which put it top-left on every
            screen and made the rail's first row a header that held nothing else. It
            now lives in the content column's header, at the end — so top right in
            English and Arabic, and mirrored in Hebrew, which is where a brand
            belongs when the layout is right-to-left and the reader reads from the
            right. `justify-end` does that for free; a physical `right` would have
            put it on the wrong side for every Hebrew reader.

            The mark itself is the locale's own word set to the side: דַּעַת is the
            Hebrew counterpart of علم — knowledge, not wisdom, which is a different
            claim — and it is a common noun in the corpus rather than a borrowing.

            The drawer trigger stays at the start, and the collapse control stayed in
            the rail footer where it already was.
        */}
        {/*
            Sticky everywhere except where the page is for reading.

            The brand is not worth 56 pixels of every scroll on every route. On
            search — a list you scan and scroll back through — a header pinned to
            the top is a way home and a place to see where you are, so it stays. On
            a passage, the reader came for a verse in the original and a translation
            and whatever it connects to, and the permanent 56 pixels come straight
            out of that: the header competes for the first screen with the thing the
            screen is for.

            So on /passage it scrolls away, and the space goes back to the text. The
            header is not duplicated and not hidden — it is simply not pinned, so it
            behaves like a page title instead of a toolbar.

            One route for now. /read is the same argument — a chapter of scripture,
            read rather than scanned — and can take the same treatment whenever
            someone looks at it and finds it tight.
        */}
        {/*
            The landing header: brand at the start, utilities at the end, and no
            persistent rail. It is a different bar from the workspace header on
            purpose -- the landing has one job, and four corners of chrome was
            the thing making it feel like a console.
        */}
        {landing ? (
          <header className="flex h-14 items-center justify-between gap-2 border-b border-line px-3 sm:px-8">
            <div className="flex min-w-0 items-center gap-1">
              <button
                type="button"
                onClick={() => setMobileOpen(true)}
                className="icon-btn lg:hidden"
                aria-label={t('openNavigation')}
                aria-expanded={mobileOpen}
                aria-controls="ilm-mobile-drawer"
              >
                <PanelLeftOpen className="h-5 w-5" />
              </button>
              <Link href="/" className="flex min-w-0 items-center gap-2">
                <Image
                  src={logoSrc}
                  alt=""
                  width={28}
                  height={28}
                  className="h-7 w-7 shrink-0 object-contain"
                  priority
                />
                <span className="truncate text-[17px] font-medium tracking-tight">Yada Ilm</span>
              </Link>
            </div>

            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                onClick={() => setQuickJumpOpen(true)}
                aria-label={`${t('jump')} (${shortcutLabel})`}
                title={`${t('jump')} (${shortcutLabel})`}
                className="glass-surface inline-flex h-8 items-center gap-1.5 rounded-full border border-line px-2.5 text-xs text-fg-muted transition-colors hover:border-accent/50 hover:text-fg"
              >
                <Search className="h-3.5 w-3.5" aria-hidden />
                <span className="hidden sm:inline">{t('jump')}</span>
                <kbd
                  dir="ltr"
                  className="hidden rounded border border-line bg-bg px-1 py-0.5 font-mono text-[10px] text-fg-faint sm:inline"
                >
                  {shortcutLabel}
                </kbd>
              </button>
              <LanguageSwitcher collapsed={false} compact />
              <button
                type="button"
                onClick={() => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')}
                className="icon-btn"
                aria-label={resolvedTheme === 'dark' ? t('switchToLight') : t('switchToDark')}
                title={resolvedTheme === 'dark' ? t('lightTheme') : t('darkTheme')}
              >
                {resolvedTheme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
              </button>
              <Link href="/settings" className="icon-btn hidden sm:grid" aria-label={t('settings')} title={t('settings')}>
                <Settings className="h-4 w-4" />
              </Link>
              <Link href="/support" className="icon-btn hidden sm:grid" aria-label={t('support')} title={t('support')}>
                <Heart className="h-4 w-4" />
              </Link>
            </div>
          </header>
        ) : null}

        <div
          className={[
            'flex h-14 items-center justify-end gap-2 border-b border-line px-3 sm:px-8',
            landing ? 'hidden' : '',
            scrollAwayHeader ? '' : 'sticky top-0 z-30 bg-bg/85 backdrop-blur',
          ].join(' ')}
        >
          <button
            type="button"
            ref={hamburgerRef}
            onClick={() => setMobileOpen(true)}
            className="icon-btn me-auto lg:hidden"
            aria-label={t('openNavigation')}
            aria-expanded={mobileOpen}
            aria-controls="ilm-mobile-drawer"
          >
            <PanelLeftOpen className="h-5 w-5" />
          </button>
          <button
            type="button"
            onClick={() => setQuickJumpOpen(true)}
            aria-label={`Quick Jump (${shortcutLabel})`}
            title={`Quick Jump (${shortcutLabel})`}
            className="glass-surface inline-flex h-8 items-center gap-1.5 rounded-full border border-line px-2.5 text-xs text-fg-muted transition-colors hover:border-accent/50 hover:text-fg"
          >
            <Search className="h-3.5 w-3.5" aria-hidden />
            <span className="hidden sm:inline">Jump</span>
            <kbd
              dir="ltr"
              className="hidden rounded border border-line bg-bg px-1 py-0.5 font-mono text-[10px] text-fg-faint sm:inline"
            >
              {shortcutLabel}
            </kbd>
          </button>
          <Link
            href="/"
            onClick={() => clearSearch()}
            className="flex items-center gap-2"
            aria-label={t('home')}
          >
            {/*
                The name in all three of the languages the corpus is read in, with
                the reader's own script carrying the weight and the other two quiet.

                Showing only the locale's word was the previous behaviour and it was
                a small lie in both directions: an English reader saw "Ilm علم" and
                reasonably concluded the app was an Arabic product with an English
                interface, and a Hebrew reader saw "Ilm דַּעַת" and could not tell
                what the other two-thirds of the corpus was read in. The mark now
                says what is actually true, which is that this is one name in
                several scripts — and it is the same name, so the letters are the
                same word rather than three translations to keep in sync.

                The locale keys map onto the scripts one for one, so which word is
                emphasised is read off the locale rather than a parallel piece of
                state that could disagree with it.
            */}
            <span className="flex min-w-0 items-baseline gap-1.5 truncate text-[17px] tracking-tight">
              {(Object.keys(tb.raw('marks')) as Array<'latin' | 'arabic' | 'hebrew'>).map((script) => (
                <span
                  key={script}
                  dir={script === 'latin' ? 'ltr' : 'rtl'}
                  className={
                    script === localeScript
                      ? 'font-medium text-fg'
                      : 'font-medium text-fg-faint'
                  }
                >
                  {tb(`marks.${script}`)}
                </span>
              ))}
            </span>
            <span className="grid h-7 w-7 place-items-center overflow-hidden rounded-lg">
              <Image
                src={logoSrc}
                alt=""
                width={28}
                height={28}
                className="h-7 w-7 object-contain"
                priority
              />
            </span>
          </Link>
        </div>

        {/* 1-tap mobile navigation carousel on non-reading routes so readers can jump
            between Search, Weigh, Verify, Read, Library, and Journeys without opening the drawer. */}
        {!scrollAwayHeader ? (
          <div className="border-b border-line bg-bg/85 backdrop-blur lg:hidden">
            <NavCarousel
              pathname={pathname}
              variant="mobile-bar"
              onNavigate={(href) => {
                if (href === '/') clearSearch();
                setMobileOpen(false);
              }}
            />
          </div>
        ) : null}

        {/* The skip link targets this, so it needs an id of its own: the rail is
            before it in the DOM and holds the first focusable elements. */}
        <main
          id="ilm-content"
          tabIndex={-1}
          className={[
            'min-w-0 flex-1',
            // Reserve room for the mobile bottom tab bar (and the compare tray when open).
            trayCount > 0 && pathname !== '/compare' ? 'pb-36 md:pb-20 lg:pb-0' : 'pb-20 lg:pb-0',
          ].join(' ')}
        >
          {children}
        </main>

        {/* Thumb-zone bottom navigation bar on phones & tablets (< lg). */}
        <nav
          aria-label="Primary mobile navigation"
          className="glass-surface fixed inset-x-0 bottom-0 z-30 border-t border-line pb-[env(safe-area-inset-bottom)] lg:hidden"
        >
          <div className="mx-auto grid max-w-lg grid-cols-5 px-1.5 py-1">
            {[
              { href: '/', label: 'Search', icon: Search, active: pathname === '/' },
              { href: '/ask', label: 'Ask', icon: Sparkles, active: pathname.startsWith('/ask') },
              { href: '/read', label: 'Read', icon: BookOpen, active: pathname.startsWith('/read') },
              { href: '/journeys', label: 'Journeys', icon: Route, active: pathname.startsWith('/journeys') },
              { href: '/library', label: 'Library', icon: Bookmark, active: pathname.startsWith('/library') },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={[
                    'flex min-h-[44px] flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1 text-[10px] font-medium transition-all duration-150 active:scale-95',
                    item.active ? 'bg-accent-soft/70 text-accent' : 'text-fg-muted hover:text-fg',
                  ].join(' ')}
                  aria-current={item.active ? 'page' : undefined}
                >
                  <Icon className="h-4 w-4" aria-hidden />
                  <span className="truncate">{item.label}</span>
                </Link>
              );
            })}
          </div>
        </nav>
      </div>
      {quickJumpOpen ? (
        <QuickJumpModal open={quickJumpOpen} onClose={() => setQuickJumpOpen(false)} />
      ) : null}
    </div>
  );
}

/**
 * A page inside the shell, with the standard measure and gutters.
 *
 * The shell no longer carries padding of its own, because the search page needs a
 * different measure (a narrow reading column with a composer pinned under it) and
 * the comparison page needs the full width of the window. One container, declared
 * per page, is easier to reason about than padding that every page has to undo.
 */
export function Page({ children, wide = false }: { children: React.ReactNode; wide?: boolean }) {
  return (
    <Shell>
      <div className={`mx-auto w-full px-5 py-10 sm:px-8 ${wide ? 'max-w-[1600px]' : 'max-w-4xl'}`}>{children}</div>
    </Shell>
  );
}

export function PageHeader({ title, description, action }: { title: string; description?: string; action?: React.ReactNode }) {
  return (
    <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        <h1 className="text-2xl font-medium tracking-tight">{title}</h1>
        {description ? <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-fg-muted">{description}</p> : null}
      </div>
      {action}
    </div>
  );
}

export function Empty({ icon: Icon = Sparkles, title, children }: { icon?: typeof Sparkles; title: string; children?: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-dashed border-line px-6 py-16 text-center">
      <span className="mx-auto mb-4 grid h-11 w-11 place-items-center rounded-full bg-panel text-fg-muted">
        <Icon className="h-5 w-5" />
      </span>
      <p className="text-[15px] font-medium">{title}</p>
      {children ? <div className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-fg-muted">{children}</div> : null}
    </div>
  );
}
