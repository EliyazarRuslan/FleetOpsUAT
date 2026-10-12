import type { KeyboardEvent } from 'react';

/**
 * The tab a key press moves to inside a tablist (WAI-ARIA tabs pattern):
 * Left/Right wrap through the tabs, Home/End jump to the ends. Null for any
 * other key.
 */
export function tabKeyTarget<T>(order: readonly T[], current: T, key: string): T | null {
  if (order.length === 0) return null;
  const at = Math.max(0, order.indexOf(current));
  if (key === 'ArrowRight') return order[(at + 1) % order.length];
  if (key === 'ArrowLeft') return order[(at - 1 + order.length) % order.length];
  if (key === 'Home') return order[0];
  if (key === 'End') return order[order.length - 1];
  return null;
}

/**
 * onKeyDown for each role="tab" button in a hand-built tablist: selects the
 * target tab and moves focus to it. Each tab needs data-tab-id={id} and a
 * roving tabIndex (0 when selected, -1 otherwise).
 */
export function tablistKeyDown<T extends string>(order: readonly T[], current: T, onChange: (id: T) => void) {
  return (e: KeyboardEvent<HTMLElement>) => {
    const next = tabKeyTarget(order, current, e.key);
    if (next === null) return;
    e.preventDefault();
    onChange(next);
    const list = e.currentTarget.closest('[role="tablist"]');
    list?.querySelector<HTMLElement>(`[data-tab-id="${next}"]`)?.focus();
  };
}
