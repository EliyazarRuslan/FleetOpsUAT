import { fmtDate } from '@/lib/format/date';
import { statusTone } from '@/lib/status/statusTone';
import { earlyJobPays, type EarlyJobState } from '@/lib/claims/earlyStart';

/**
 * Display helpers for the Command center (design system v2): the header day
 * line, slot booked readouts, the six status tones and SGD money. Pure — the
 * components only render what these return.
 */

/** The six status tones of design system v2. */
export type PillTone = 'neutral' | 'info' | 'success' | 'warning' | 'danger' | 'muted';

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** "Saturday 29 Nov 2026 · 46 jobs"; the count is left out while it loads. */
export function plannerDayLine(date: string, total?: number): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  const weekday = m
    ? new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))).toLocaleDateString('en-GB', { weekday: 'long', timeZone: 'UTC' })
    : '';
  const day = [weekday, fmtDate(date)].filter(Boolean).join(' ');
  return total == null ? day : `${day} · ${plural(total, 'job')}`;
}

export interface SlotMeter {
  /** Fill width, 0–100. */
  pct: number;
  /** neutral = room left, warning = full, danger = over capacity. */
  tone: 'neutral' | 'warning' | 'danger';
  /** "8 of 9 booked". */
  label: string;
  /** Booked reached capacity (full or over). */
  full: boolean;
}

/** Booked vs capacity for a slot header bar; null for an uncapped lane. */
export function slotMeter(booked: number, max?: number): SlotMeter | null {
  if (!max || max <= 0) return null;
  const pct = Math.min(100, Math.max(0, Math.round((booked / max) * 100)));
  const tone = booked > max ? 'danger' : booked === max ? 'warning' : 'neutral';
  return { pct, tone, label: `${booked} of ${max} booked`, full: booked >= max };
}

/** Footer of a slot summary tile: "1 slot free", "Full" or "2 over"; null when uncapped. */
export function slotTileFoot(booked: number, max?: number): { text: string; tone: 'neutral' | 'warning' | 'danger' } | null {
  if (!max || max <= 0) return null;
  if (booked > max) return { text: `${booked - max} over`, tone: 'danger' };
  if (booked === max) return { text: 'Full', tone: 'warning' };
  return { text: `${plural(max - booked, 'slot')} free`, tone: 'neutral' };
}

/** Job status → one of the six tones. Pending reads neutral and Cancelled
 *  muted here; everything else follows the shared status map. */
export function jobStatusTone(status: string | null | undefined): PillTone {
  const key = (status ?? '').trim().replace(/[_\s]+/g, ' ').toUpperCase();
  if (key === '' || key === 'PENDING') return 'neutral';
  if (key === 'CANCELLED' || key === 'CANCELED') return 'muted';
  return statusTone(status);
}

const MONEY = new Intl.NumberFormat('en-SG', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** "SGD 1,234.56" (negatives "-SGD 12.00"). */
export function fmtSgd(amount: number): string {
  return `${amount < 0 ? '-' : ''}SGD ${MONEY.format(Math.abs(amount))}`;
}

/** Early job result → pill tone: paid states green, a held $ amber, the rest muted. */
export function earlyResultTone(state: EarlyJobState): PillTone {
  if (earlyJobPays(state)) return 'success';
  if (state === 'LATE') return 'warning';
  return 'muted';
}

/** Header total of the Early jobs card: "2 earned · SGD 50.00". */
export function earlyEarnedSummary(states: readonly EarlyJobState[], amount: number): string {
  const earned = states.filter(earlyJobPays).length;
  return `${earned} earned · ${fmtSgd(earned * amount)}`;
}
