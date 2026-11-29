/**
 * Canonical semantic-tone class table — the single source for status pill
 * washes. StatusBadge renders with it; anything else that must tint a control
 * to a status tone (selects, dots, tinted rows) imports it from here instead
 * of keeping a local copy that can drift.
 */

export type SemanticTone = 'success' | 'warning' | 'danger' | 'info' | 'neutral';

export const SEMANTIC_TONE_CLASSES: Record<SemanticTone, string> = {
  success: 'bg-[var(--status-success-bg)] text-[var(--status-success-fg)]',
  warning: 'bg-[var(--status-warning-bg)] text-[var(--status-warning-fg)]',
  danger: 'bg-[var(--status-danger-bg)] text-[var(--status-danger-fg)]',
  info: 'bg-[var(--status-info-bg)] text-[var(--status-info-fg)]',
  neutral: 'bg-[var(--status-neutral-bg)] text-[var(--status-neutral-fg)]',
};

/** Sixth tone of design system v2 (closed / inactive). Kept out of
 *  SemanticTone so the shared status map and its exhaustive tone records stay
 *  five-way; StatusBadge accepts it as an explicit `tone`. */
export const MUTED_TONE_CLASS = 'bg-[var(--status-muted-bg)] text-[var(--status-muted-fg)]';
