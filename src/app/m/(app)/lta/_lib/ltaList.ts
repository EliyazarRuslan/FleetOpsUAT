import { DUE_SOON_DAYS, dueBucket } from '@/lib/mobile/dueDate';
import type { LtaInspection } from '@/app/(dashboard)/lta-inspections/_components/types';

export type DueFilter = 'overdue' | 'soon' | 'all';

const LABEL: Record<DueFilter, string> = { overdue: 'Overdue', soon: 'Due soon', all: 'All' };

/** Soonest first; undated last. */
export function sortByDue(rows: readonly LtaInspection[]): LtaInspection[] {
  return [...rows].sort((a, b) => (a.daysLeft ?? Number.POSITIVE_INFINITY) - (b.daysLeft ?? Number.POSITIVE_INFINITY));
}

export function filterInspections(rows: readonly LtaInspection[], filter: DueFilter): LtaInspection[] {
  const sorted = sortByDue(rows);
  if (filter === 'all') return sorted;
  return sorted.filter((r) => dueBucket(r.daysLeft) === (filter === 'overdue' ? 'overdue' : 'soon'));
}

export function dueFilterOptions(rows: readonly LtaInspection[] | undefined) {
  return (['overdue', 'soon', 'all'] as const).map((value) => ({
    value,
    label: rows ? `${LABEL[value]} · ${filterInspections(rows, value).length}` : LABEL[value],
  }));
}

/** The next inspection that is due (today or later) — the next piece of work. */
export function nextDue(rows: readonly LtaInspection[]): LtaInspection | null {
  return sortByDue(rows).find((r) => r.daysLeft != null && r.daysLeft >= 0) ?? null;
}

export const LTA_EMPTY: Record<DueFilter, { title: string; description: string; tone: 'success' | 'neutral' }> = {
  overdue: { title: 'No overdue inspections', description: 'Every inspection is within its due date.', tone: 'success' },
  soon: { title: `Nothing due in the next ${DUE_SOON_DAYS} days`, description: 'Check All for later inspections.', tone: 'success' },
  all: { title: 'No LTA inspections to show', description: 'Inspections the office records appear here.', tone: 'neutral' },
};
