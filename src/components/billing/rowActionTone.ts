import type { SemanticTone } from '@/components/ui/StatusBadge';

/**
 * Tinted row-action recipes for `Button variant="ghost"` inside billing tables.
 *
 * Row actions carry meaning, so they get a semantic wash rather than eight
 * hand-mixed palette pairs: send/resend reads informational, waive is a
 * deliberate write-off (caution), dispute and void are alarms, and
 * redeem / mark-paid close the loop successfully.
 *
 * Hover moves the wash toward its foreground. On light surfaces, blend
 * a little primary ink into the label to keep the stronger tint readable.
 */
export const ROW_ACTION_TONE: Record<SemanticTone, string> = {
  success:
    'bg-[var(--status-success-bg)] text-[var(--status-success-fg)] hover:bg-[color-mix(in_srgb,var(--status-success-bg)_82%,var(--status-success-fg))] hover:text-[color:color-mix(in_srgb,var(--status-success-fg)_var(--billing-hover-tone,80%),var(--color-ink))]',
  warning:
    'bg-[var(--status-warning-bg)] text-[var(--status-warning-fg)] hover:bg-[color-mix(in_srgb,var(--status-warning-bg)_82%,var(--status-warning-fg))] hover:text-[color:color-mix(in_srgb,var(--status-warning-fg)_var(--billing-hover-tone,80%),var(--color-ink))]',
  danger:
    'bg-[var(--status-danger-bg)] text-[var(--status-danger-fg)] hover:bg-[color-mix(in_srgb,var(--status-danger-bg)_82%,var(--status-danger-fg))] hover:text-[color:color-mix(in_srgb,var(--status-danger-fg)_var(--billing-hover-tone,80%),var(--color-ink))]',
  info:
    'bg-[var(--status-info-bg)] text-[var(--status-info-fg)] hover:bg-[color-mix(in_srgb,var(--status-info-bg)_82%,var(--status-info-fg))] hover:text-[color:color-mix(in_srgb,var(--status-info-fg)_var(--billing-hover-tone,80%),var(--color-ink))]',
  neutral:
    'bg-[var(--status-neutral-bg)] text-[var(--status-neutral-fg)] hover:bg-[color-mix(in_srgb,var(--status-neutral-bg)_82%,var(--status-neutral-fg))] hover:text-[var(--status-neutral-fg)]',
};

/** Named billing row actions → tone. Keeps the vocabulary in one place. */
export const ROW_ACTION_CLASS = {
  send: ROW_ACTION_TONE.info,
  resend: ROW_ACTION_TONE.info,
  waive: ROW_ACTION_TONE.warning,
  dispute: ROW_ACTION_TONE.danger,
  void: ROW_ACTION_TONE.danger,
  markPaid: ROW_ACTION_TONE.success,
  redeem: ROW_ACTION_TONE.success,
} as const;
