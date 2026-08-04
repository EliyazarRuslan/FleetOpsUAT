// Completed-tab filtering for the mobile Assignments screen — pure helpers so
// the page component stays thin and the rules are unit-testable.
import { sgDateString } from '@/lib/sgTime';
import type { AssignmentCard } from '@/lib/mobile/types';

export interface CompletedFilter {
  /** Free-text match on vehicle, detail no, company, scope. */
  q: string;
  /** Exact SGT day, 'yyyy-MM-dd' (from the calendar picker). '' = off. */
  day: string;
  /** SGT month, 'yyyy-MM'. '' = off. Ignored while `day` is set. */
  month: string;
}

export const EMPTY_COMPLETED_FILTER: CompletedFilter = { q: '', day: '', month: '' };

export function hasActiveFilter(f: CompletedFilter): boolean {
  return f.q.trim() !== '' || f.day !== '' || f.month !== '';
}

/** SGT day ('yyyy-MM-dd') a completed card belongs to — per-visit completion
 *  stamp first, dispatch date as the fallback for legacy rows. */
export function cardDaySg(card: AssignmentCard): string {
  const iso =
    card.type === 'DETAILING' ? card.completedAt ?? card.dispatchedAt : card.reportedAt;
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return iso.slice(0, 10);
  return sgDateString(d);
}

export function filterCompleted(
  cards: AssignmentCard[],
  filter: CompletedFilter,
): AssignmentCard[] {
  const q = filter.q.trim().toLowerCase();
  return cards.filter((c) => {
    if (q) {
      const hay = [
        c.vehicleNumber,
        c.type === 'DETAILING' ? c.assignedDetailNo : null,
        c.type === 'DETAILING' ? c.detailNo : null,
        c.type === 'DETAILING' ? c.company : null,
        c.type === 'DETAILING' ? c.assignedScope : null,
        c.type === 'DETAILING' ? c.jobScope : null,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }
    if (filter.day) return cardDaySg(c) === filter.day;
    if (filter.month) return cardDaySg(c).startsWith(filter.month);
    return true;
  });
}

export interface CompletedDayGroup {
  /** 'yyyy-MM-dd' SGT day ('' groups undated legacy rows last). */
  day: string;
  cards: AssignmentCard[];
}

/** Group cards by SGT completion day, preserving the API's newest-first
 *  order inside each group; groups themselves sort newest day first. */
export function groupByDay(cards: AssignmentCard[]): CompletedDayGroup[] {
  const byDay = new Map<string, AssignmentCard[]>();
  for (const c of cards) {
    const day = cardDaySg(c);
    const list = byDay.get(day);
    if (list) list.push(c);
    else byDay.set(day, [c]);
  }
  return [...byDay.entries()]
    .sort(([a], [b]) => (a === '' ? 1 : b === '' ? -1 : b.localeCompare(a)))
    .map(([day, groupCards]) => ({ day, cards: groupCards }));
}

/** 'Mon, 4 Aug 2026' header for a 'yyyy-MM-dd' day ('' → 'Undated'). */
export function dayLabel(day: string): string {
  if (!day) return 'Undated';
  const d = new Date(`${day}T00:00:00Z`);
  if (isNaN(d.getTime())) return day;
  return d.toLocaleDateString('en-SG', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}
