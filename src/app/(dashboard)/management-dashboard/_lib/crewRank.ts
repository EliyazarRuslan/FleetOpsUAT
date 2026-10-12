/** Leaderboard ranking for the Crew band — recomputed for whichever figure the table is sorted by. */

import type { CrewRow } from '@/lib/managementDashboard/types';

export type CrewSortKey = 'completed' | 'completionPct';

const OTHER: Record<CrewSortKey, CrewSortKey> = { completed: 'completionPct', completionPct: 'completed' };

/**
 * Rows sorted by `key` (then the other figure, then name) with competition
 * ranks: equal on both figures share a rank and the next row skips the gap.
 * Returns new rows; the input is untouched.
 */
export function rankCrew(rows: readonly CrewRow[], key: CrewSortKey): CrewRow[] {
  const other = OTHER[key];
  const sorted = [...rows].sort((a, b) => b[key] - a[key] || b[other] - a[other] || a.name.localeCompare(b.name));
  const ranked: CrewRow[] = [];
  sorted.forEach((row, index) => {
    const previous = ranked[index - 1];
    const tied = previous !== undefined && previous[key] === row[key] && previous[other] === row[other];
    ranked.push({ ...row, rank: tied ? previous.rank : index + 1 });
  });
  return ranked;
}
