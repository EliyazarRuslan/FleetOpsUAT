import { fmtNumber } from '@/lib/format/number';
export type StatTone = 'neutral' | 'success' | 'warning' | 'danger' | 'info';

/** Legacy tone names accepted from older callers. */
export type LegacyStatTone = StatTone | 'ready' | 'critical';

export const LEGACY_TONE: Record<LegacyStatTone, StatTone> = {
  neutral: 'neutral',
  success: 'success',
  warning: 'warning',
  danger: 'danger',
  info: 'info',
  ready: 'success',
  critical: 'danger',
};

export const VALUE_TONE_CLASS: Record<StatTone, string> = {
  neutral: 'text-ink',
  success: 'text-[var(--status-success-fg)]',
  warning: 'text-[var(--status-warning-fg)]',
  danger: 'text-[var(--status-danger-fg)]',
  info: 'text-[var(--status-info-fg)]',
};

/**
 * True when a KPI value reads as zero: 0, "0", "0%", "$0.00". Placeholders
 * like "—" are not zero (they mean "unknown").
 */
export function isZeroValue(value: string | number): boolean {
  if (typeof value === 'number') return value === 0;
  const digits = value.replace(/[^0-9.]/g, '');
  return digits !== '' && Number(digits) === 0;
}

export function formatStatValue(value: string | number): string {
  return typeof value === 'number' ? fmtNumber(value) : value;
}
