import { describe, expect, it } from 'vitest';
import { nextMenuIndex } from './menu-nav';

describe('nextMenuIndex', () => {
  it('enters the menu from the trigger', () => {
    expect(nextMenuIndex(-1, 4, 'ArrowDown')).toBe(0);
    expect(nextMenuIndex(-1, 4, 'ArrowUp')).toBe(3);
  });

  it('moves and wraps in both directions', () => {
    expect(nextMenuIndex(0, 4, 'ArrowDown')).toBe(1);
    expect(nextMenuIndex(3, 4, 'ArrowDown')).toBe(0);
    expect(nextMenuIndex(0, 4, 'ArrowUp')).toBe(3);
  });

  it('jumps to the ends', () => {
    expect(nextMenuIndex(2, 5, 'Home')).toBe(0);
    expect(nextMenuIndex(2, 5, 'End')).toBe(4);
  });

  it('ignores keys it does not own and empty menus', () => {
    expect(nextMenuIndex(1, 4, 'Tab')).toBeNull();
    expect(nextMenuIndex(1, 0, 'ArrowDown')).toBeNull();
  });
});
