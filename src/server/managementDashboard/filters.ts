/**
 * Query-string → inclusive yyyy-mm-dd window for every Management Dashboard
 * route. `today` (SGT) is injected so tests are deterministic.
 */
import { z } from 'zod';
import type { Cat, Grain, Window } from '@/lib/managementDashboard/types';

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const MAX_DAYS = 400;

const schema = z.object({
  month: z.string().regex(MONTH, 'month must be yyyy-mm').optional(),
  from: z.string().regex(ISO, 'from must be yyyy-mm-dd').optional(),
  to: z.string().regex(ISO, 'to must be yyyy-mm-dd').optional(),
  grain: z.enum(['day', 'week', 'month']).default('day'),
  cat: z.enum(['all', 'detailing', 'recovery']).default('all'),
});

export class WindowError extends Error {}

/** First and last day of a yyyy-mm month. */
export function monthBounds(month: string): { from: string; to: string } {
  const [y, m] = month.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { from: `${month}-01`, to: `${month}-${String(last).padStart(2, '0')}` };
}

const dayDiff = (a: string, b: string) =>
  Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

/** True when the window is exactly one calendar month. */
export function isWholeMonth(w: Window): boolean {
  const b = monthBounds(w.month);
  return w.from === b.from && w.to === b.to;
}

export function parseWindow(sp: URLSearchParams, today: string): Window {
  const raw: Record<string, string> = {};
  for (const k of ['month', 'from', 'to', 'grain', 'cat']) {
    const v = sp.get(k);
    if (v) raw[k] = v;
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) throw new WindowError(parsed.error.issues.map((i) => i.message).join('; '));
  const { grain, cat } = parsed.data;
  const month = parsed.data.month ?? today.slice(0, 7);
  let { from, to } = monthBounds(month);
  if (parsed.data.from || parsed.data.to) {
    from = parsed.data.from ?? from;
    to = parsed.data.to ?? to;
  }
  if (from > to) throw new WindowError('from must be on or before to');
  if (dayDiff(from, to) > MAX_DAYS) throw new WindowError(`window may not exceed ${MAX_DAYS} days`);
  return { from, to, grain: grain as Grain, cat: cat as Cat, month: from.slice(0, 7) };
}
