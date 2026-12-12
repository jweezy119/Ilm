/**
 * Tiny zero-dependency OS shortcut detector so Shell.tsx can render `⌘K` /
 * `Ctrl+K` without pulling the Command Palette parser or curated journeys into
 * the initial shared bundle.
 */
export function getShortcutLabel(platformOrUa?: string): '⌘K' | 'Ctrl+K' {
  const probe =
    platformOrUa ??
    (typeof navigator !== 'undefined'
      ? `${(navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform ?? ''} ${navigator.platform ?? ''} ${navigator.userAgent ?? ''}`
      : '');
  return /\b(?:mac|macintosh|macintel|iphone|ipad|ipod|darwin)\b/i.test(probe) ? '⌘K' : 'Ctrl+K';
}
