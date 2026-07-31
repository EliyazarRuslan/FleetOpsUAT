import { monthSg, fmtIsoDate } from '@/lib/sgTime';

/** en-SG display date for an ISO yyyy-mm-dd string. */
export function fmtDate(iso: string): string {
  return fmtIsoDate(iso);
}

/** "01 Jul 2026 – 31 Jul 2026", or a single date when from === to. */
export function fmtRangeLabel(from: string, to: string): string {
  if (!from || !to) return '';
  return from === to ? fmtDate(from) : `${fmtDate(from)} – ${fmtDate(to)}`;
}

/** First and last day of the current Singapore month, as ISO strings. */
export function currentMonth(): { from: string; to: string } {
  const month = monthSg();
  const [year, m] = month.split('-').map(Number);
  // Day 0 of the next month is the last day of this one.
  const lastDay = new Date(Date.UTC(year, m, 0)).getUTCDate();
  return { from: `${month}-01`, to: `${month}-${String(lastDay).padStart(2, '0')}` };
}
