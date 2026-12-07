/**
 * Keyboard movement inside a popover menu.
 *
 * Pure so the wrap-around behaviour can be tested without a DOM. `current` is
 * the focused index, or -1 when focus is still on the trigger.
 */
export function nextMenuIndex(
  current: number,
  count: number,
  key: string
): number | null {
  if (count <= 0) return null;
  if (key !== 'ArrowDown' && key !== 'ArrowUp' && key !== 'Home' && key !== 'End') return null;

  if (key === 'Home') return 0;
  if (key === 'End') return count - 1;

  const delta = key === 'ArrowDown' ? 1 : -1;
  // From the trigger, down enters at the top and up enters at the bottom.
  if (current < 0) return delta === 1 ? 0 : count - 1;
  return (current + delta + count) % count;
}

/**
 * Tab inside an open menu wraps instead of leaving it, so keyboard focus does
 * not escape into the page behind a popover that is still visible.
 */
export function trapTabIndex(current: number, count: number, shift: boolean): number | null {
  if (count <= 0) return null;
  const delta = shift ? -1 : 1;
  if (current < 0) return delta === 1 ? 0 : count - 1;
  return (current + delta + count) % count;
}
