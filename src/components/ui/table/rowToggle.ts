import type { KeyboardEvent } from 'react';

/**
 * Props that make an expandable table row work from the keyboard as well as
 * the mouse: focusable, announces its expanded state, toggles on Enter/Space.
 */
export function rowToggleProps(expanded: boolean, onToggle: () => void) {
  return {
    tabIndex: 0,
    'aria-expanded': expanded,
    onClick: onToggle,
    onKeyDown: (e: KeyboardEvent<HTMLElement>) => {
      if (e.target !== e.currentTarget) return;
      if (e.key !== 'Enter' && e.key !== ' ') return;
      e.preventDefault();
      onToggle();
    },
  } as const;
}
