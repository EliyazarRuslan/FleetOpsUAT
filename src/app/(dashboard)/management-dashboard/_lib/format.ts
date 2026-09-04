/** Number / date formatting shared by the Management Dashboard bands. */

import { formatCurrency } from '@/lib/utils';

/** "$1,234.00" — the money convention (SGD dollars, never cents). */
export function money(value: number | null | undefined): string {
  return formatCurrency(value ?? 0);
}

/** "$1.2k" — chart value labels, where a full amount would collide. */
export function moneyCompact(value: number): string {
  const abs = Math.abs(value);
  if (abs >= 1000) return `$${(value / 1000).toFixed(abs >= 10_000 ? 0 : 1)}k`;
  return `$${Math.round(value)}`;
}

/** "92.4%" — percentages arrive 0–100 from the folds. */
export function pct(value: number | null | undefined, digits = 1): string {
  return `${(value ?? 0).toFixed(digits)}%`;
}

/** "42%" — shares arrive 0–1. */
export function share(value: number | null | undefined): string {
  return `${Math.round((value ?? 0) * 100)}%`;
}

/** Thousand-separated integer. */
export function int(value: number | null | undefined): string {
  return (value ?? 0).toLocaleString('en-SG');
}

/** One decimal place, trailing ".0" kept so a column stays on the same rhythm. */
export function dec1(value: number | null | undefined): string {
  return (value ?? 0).toFixed(1);
}

/** "14:35" in SGT — the "Live · HH:mm" readout. */
export function clockSg(ms: number | null | undefined): string {
  if (!ms) return '—';
  return new Date(ms).toLocaleTimeString('en-SG', {
    hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Singapore',
  });
}

/** Completion tone thresholds shared by every percentage bar. */
export function pctTone(value: number): 'success' | 'warning' | 'danger' {
  if (value >= 90) return 'success';
  if (value >= 75) return 'warning';
  return 'danger';
}
