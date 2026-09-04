import { ROSTER_SLOTS, type DayType, type RosterRate, type RosterRateInput, type RosterSlot } from '@/lib/breakdownRoster/types';

/** Editable copy of a rate row — strings while typing, stable `key` for React. */
export interface RateDraft {
  key: string;
  id?: number;
  slot: RosterSlot;
  dayType: DayType;
  amount: string;
  effectiveFrom: string;
  effectiveTo: string;
  userId: string;
  note: string;
}

export function toDrafts(rates: readonly RosterRate[]): RateDraft[] {
  return rates.map((r) => ({
    key: `rate-${r.id}`,
    id: r.id,
    slot: r.slot,
    dayType: r.dayType,
    amount: r.amount.toFixed(2),
    effectiveFrom: r.effectiveFrom,
    effectiveTo: r.effectiveTo ?? '',
    userId: r.userId ?? '',
    note: r.note ?? '',
  }));
}

export function newDraft(slot: RosterSlot, seq: number, effectiveFrom: string): RateDraft {
  return { key: `new-${seq}`, slot, dayType: 'WEEKDAY', amount: '0.00', effectiveFrom, effectiveTo: '', userId: '', note: '' };
}

export function updateDraft(list: readonly RateDraft[], key: string, patch: Partial<RateDraft>): RateDraft[] {
  return list.map((d) => (d.key === key ? { ...d, ...patch } : d));
}

export function removeDraft(list: readonly RateDraft[], key: string): RateDraft[] {
  return list.filter((d) => d.key !== key);
}

/** Rates (or drafts) bucketed per slot, every slot present even when empty. */
export function groupBySlot<T extends { slot: RosterSlot }>(list: readonly T[]): Record<RosterSlot, T[]> {
  const out: Record<RosterSlot, T[]> = { 1: [], 2: [], 3: [] };
  for (const item of list) out[item.slot].push(item);
  return out;
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function parseAmount(raw: string): number | null {
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.round(n * 100) / 100;
}

export type DraftConversion = { ok: true; inputs: RosterRateInput[] } | { ok: false; error: string };

/** Drafts → PUT payload, or the first human-readable problem. */
export function draftsToInputs(drafts: readonly RateDraft[]): DraftConversion {
  const inputs: RosterRateInput[] = [];
  for (const [i, d] of drafts.entries()) {
    const label = `Row ${i + 1}`;
    const amount = parseAmount(d.amount);
    if (amount === null) return { ok: false, error: `${label}: amount must be a number ≥ 0.` };
    if (!ISO_DATE_RE.test(d.effectiveFrom)) return { ok: false, error: `${label}: effective-from date is required.` };
    const effectiveTo = d.effectiveTo.trim();
    if (effectiveTo && !ISO_DATE_RE.test(effectiveTo)) return { ok: false, error: `${label}: effective-to must be a date.` };
    if (effectiveTo && effectiveTo < d.effectiveFrom) return { ok: false, error: `${label}: effective-to is before effective-from.` };
    inputs.push({
      id: d.id,
      slot: d.slot,
      dayType: d.dayType,
      amount,
      effectiveFrom: d.effectiveFrom,
      effectiveTo: effectiveTo || null,
      userId: d.userId.trim() || null,
      note: d.note.trim() || null,
    });
  }
  return { ok: true, inputs };
}

/** Sort for display: general rates first, then per-person; newest effective-from first within a day type. */
export function sortRates<T extends { dayType: DayType; effectiveFrom: string; userId: string | null }>(list: readonly T[]): T[] {
  const dayOrder: Record<DayType, number> = { WEEKDAY: 0, SAT: 1, SUNPH: 2 };
  return [...list].sort((a, b) => {
    if (dayOrder[a.dayType] !== dayOrder[b.dayType]) return dayOrder[a.dayType] - dayOrder[b.dayType];
    if ((a.userId ? 1 : 0) !== (b.userId ? 1 : 0)) return a.userId ? 1 : -1;
    return a.effectiveFrom < b.effectiveFrom ? 1 : a.effectiveFrom > b.effectiveFrom ? -1 : 0;
  });
}

export { ROSTER_SLOTS };

/** Column headers shared by the rate card view and editor. */
export const RATE_COLUMNS = ['Day type', 'Amount', 'Effective from', 'Effective to', 'Person', 'Note'];
