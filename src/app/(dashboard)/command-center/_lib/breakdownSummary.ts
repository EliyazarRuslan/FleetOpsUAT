import type { KanbanJob } from '@/components/command-center/kanban/types';
import type { OpenBreakdownCase } from './useBoardSideData';

/** Boilerplate the server prefixes onto breakdown cases replicated from the planner. */
const PLANNER_PREFIX = /^\s*breakdown job from command center\s*:?\s*/i;

/** The case summary without the "Breakdown job from Command Center:" boilerplate; null when nothing is left. */
export function stripBreakdownPrefix(summary: string | null | undefined): string | null {
  if (!summary) return null;
  const text = summary.replace(PLANNER_PREFIX, '').trim();
  return text || null;
}

/** An open breakdown case as a board card: clean summary, the case's own status. */
export function breakdownCardJob(b: OpenBreakdownCase): KanbanJob {
  return {
    id: b.id,
    vehicleNumber: b.vehicle?.vehicleNumber ?? null,
    company: null,
    jobScope: stripBreakdownPrefix(b.summary),
    jobPic: b.assignedCce ?? b.vehicle?.cceOwner ?? null,
    status: b.status || 'OPEN',
  };
}
