/**
 * Floating suggestion panels (account, contact, company and job searches) —
 * the light menu surface the shared Select / Combobox use.
 */
export const POPOVER_PANEL = 'overflow-auto rounded-md border border-[var(--color-warm-border)] bg-surface-overlay text-ink shadow-[var(--shadow-overlay)]';

/** Header row of a suggestion table. */
export const POPOVER_HEAD = 'sticky top-0 border-b border-[var(--color-warm-border)] bg-[var(--color-muted-bg)] text-left';

/** Divider between suggestion rows and footers. */
export const POPOVER_DIVIDER = 'border-t border-[var(--color-warm-border)]';

/** A suggestion row: the keyboard-active one carries the muted fill, others on hover. */
export function popoverOptionClass(active: boolean): string {
  return active ? 'bg-[var(--color-muted-bg)] text-ink' : 'text-neutral-700 hover:bg-[var(--color-muted-bg)] hover:text-ink';
}
