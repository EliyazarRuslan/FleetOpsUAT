import type { StatusTone } from '@/lib/mobile/statusLanguage';
import type { SectionStatus } from './sectionState';

/**
 * Phone v2 tone classes: the statusLanguage tones plus `muted` (closed,
 * read-only). Colour always rides on the shared --status-* tokens and is
 * never the only signal — every use carries a text word too.
 */
export type MobileTone = StatusTone | 'muted';

/** Tint fill + text: pills and section marks. */
export const TONE_TINT: Readonly<Record<MobileTone, string>> = {
  neutral: 'bg-[var(--status-neutral-bg)] text-[var(--status-neutral-fg)]',
  info: 'bg-[var(--status-info-bg)] text-[var(--status-info-fg)]',
  success: 'bg-[var(--status-success-bg)] text-[var(--status-success-fg)]',
  warning: 'bg-[var(--status-warning-bg)] text-[var(--status-warning-fg)]',
  danger: 'bg-[var(--status-danger-bg)] text-[var(--status-danger-fg)]',
  muted: 'bg-[var(--color-muted-bg)] text-neutral-500',
};

/** Text only: status words beside a title. */
export const TONE_TEXT: Readonly<Record<MobileTone, string>> = {
  neutral: 'text-neutral-500',
  info: 'text-[var(--status-info-fg)]',
  success: 'text-[var(--status-success-fg)]',
  warning: 'text-[var(--status-warning-fg)]',
  danger: 'text-[var(--status-danger-fg)]',
  muted: 'text-neutral-500',
};

/** Small solid dot in a pill (e.g. the sync pill). */
export const TONE_DOT: Readonly<Record<MobileTone, string>> = {
  neutral: 'bg-[var(--status-neutral-fg)]',
  info: 'bg-[var(--status-info-fg)]',
  success: 'bg-[var(--status-success-fg)]',
  warning: 'bg-[var(--status-warning-fg)]',
  danger: 'bg-[var(--status-danger-fg)]',
  muted: 'bg-neutral-400',
};

/** Notice box: tint fill, matching border, tone text. */
export const TONE_NOTICE: Readonly<Record<MobileTone, string>> = {
  neutral: 'border-[var(--color-warm-border)] bg-[var(--status-neutral-bg)] text-[var(--status-neutral-fg)]',
  info: 'border-[var(--status-info-border)] bg-[var(--status-info-bg)] text-[var(--status-info-fg)]',
  success: 'border-[var(--status-success-border)] bg-[var(--status-success-bg)] text-[var(--status-success-fg)]',
  warning: 'border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] text-[var(--status-warning-fg)]',
  danger: 'border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] text-[var(--status-danger-fg)]',
  muted: 'border-[var(--color-warm-border)] bg-[var(--color-muted-bg)] text-neutral-600',
};

export interface SectionMark {
  tone: MobileTone;
  /** Decorative glyph in the 28px round mark — the status word carries the meaning. */
  glyph: string;
}

const SECTION_MARK: Readonly<Record<SectionStatus, SectionMark>> = {
  complete: { tone: 'success', glyph: '✓' },
  'needs-input': { tone: 'warning', glyph: '!' },
  error: { tone: 'danger', glyph: '!' },
  optional: { tone: 'neutral', glyph: '·' },
  locked: { tone: 'muted', glyph: '·' },
};

/** The round status mark at the start of a form section's header row. */
export function sectionMark(status: SectionStatus): SectionMark {
  return SECTION_MARK[status];
}
