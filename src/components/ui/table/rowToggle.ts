import type { MouseEvent } from 'react';

/** Anything that handles its own click: a click on it (or inside it) is not a row click. */
const CONTROL_SELECTOR = 'button, a[href], input, select, textarea, label, summary, [role="button"], [role="combobox"], [role="checkbox"], [role="switch"], [contenteditable="true"]';

/**
 * True when the click started on a control (or inside one) that sits within
 * the row, rather than on the row's plain content.
 */
export function isFromNestedControl(target: EventTarget | null, row: Element): boolean {
  if (!(target instanceof Element) || target === row) return false;
  const control = target.closest(CONTROL_SELECTOR);
  return control !== null && control !== row && row.contains(control);
}

/**
 * Mouse convenience for an expandable or drawer-opening table row: a click
 * anywhere on the row's plain content activates it. Keyboard and screen-reader
 * users use the real button in the row (RowExpandButton / RowOpenButton), so
 * the row itself stays out of the tab order and carries no ARIA state.
 */
export function rowClickProps(onActivate: () => void) {
  return {
    onClick: (e: MouseEvent<HTMLElement>) => {
      if (isFromNestedControl(e.target, e.currentTarget)) return;
      onActivate();
    },
  } as const;
}
