import { WORKSHOP_TERMINAL_STATUSES } from './findActiveWorkshopJob';

/** The fields visit grouping needs; callers may carry more. */
export interface WorkshopHistoryJob {
  id: string;
  jobId: string | null;
  workshopName: string;
  status: string;
  checkedInAt: Date;
  completedAt: Date | null;
}

export type WorkshopVisit<T extends WorkshopHistoryJob> = T & {
  /** Every workshop_jobs row folded into this visit, oldest first. */
  rowIds: string[];
};

const isTerminal = (status: string) => (WORKSHOP_TERMINAL_STATUSES as readonly string[]).includes(status);

function toVisit<T extends WorkshopHistoryJob>(rows: T[]): WorkshopVisit<T> {
  const latest = rows[rows.length - 1];
  return { ...latest, checkedInAt: rows[0].checkedInAt, rowIds: rows.map((r) => r.id) };
}

/**
 * Fold a vehicle's workshop_jobs rows into visits, newest first.
 *
 * A vehicle has at most one open workshop job (see findActiveWorkshopJob). Before
 * that rule, every edit of a detailing job's workshop text opened a new
 * CHECK_IN row and left the previous one open, so one stay showed as dozens of
 * "visits". A row opened while the previous row was still open belongs to the
 * same stay; a visit ends only when its row is COMPLETED or CANCELLED. The
 * visit shows the newest row (current workshop and status) and the first
 * row's check-in time.
 */
export function groupWorkshopVisits<T extends WorkshopHistoryJob>(rows: readonly T[]): WorkshopVisit<T>[] {
  const ordered = [...rows].sort((a, b) => a.checkedInAt.getTime() - b.checkedInAt.getTime());
  const groups: T[][] = [];
  for (const row of ordered) {
    const current = groups[groups.length - 1];
    const open = current && !isTerminal(current[current.length - 1].status);
    if (open) groups[groups.length - 1] = [...current, row];
    else groups.push([row]);
  }
  return groups.map(toVisit).reverse();
}
