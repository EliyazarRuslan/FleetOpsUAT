import type { KeyboardEvent } from 'react';

/**
 * Enter/Space activation for an element that doubles as a disclosure control
 * (a table row that expands, for instance) — the row carries the click target,
 * so keyboard users need the same reach.
 */
export function activateOnKey(activate: () => void) {
  return (e: KeyboardEvent<HTMLElement>) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    activate();
  };
}

/** Check at the time of the jump so preference changes take effect immediately. */
export function preferredScrollBehavior(): ScrollBehavior {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches ? 'auto' : 'smooth';
}
