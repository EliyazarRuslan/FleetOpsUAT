/* ----------------------------------------------------------------------------
 * Workshop job tracker — shared types, constants and pure helpers used by the
 * page and its `_components/`. No React in here.
 * -------------------------------------------------------------------------- */

import { statusLabel } from '@/lib/status/statusTone';
import { fmtCount } from '@/lib/format/number';

export interface WorkshopJob {
  id: string;
  vehicleId: string;
  workshopName: string;
  workOrderNumber: string | null;
  repairType: string;
  status: string;
  mileageIn: number | null;
  quotationAmount: number | null;
  quotationStatus: string | null;
  estimatedReadyAt: string | null;
  nextWorkshopJob: string | null;
  checkedInAt: string;
  completedAt: string | null;
  notes: string | null;
  daysInWorkshop: number;
  vehicle: { vehicleNumber: string; model: string; vehicleType: string | null; cceOwner: string | null };
  createdBy: { fullName: string } | null;
}

export interface StatusTransition {
  value: string;
  label: string;
}

const STATUS_TRANSITIONS: Record<string, StatusTransition[]> = {
  CHECK_IN: [{ value: 'PENDING', label: 'Mark pending parts' }, { value: 'ONGOING', label: 'Start repair' }],
  PENDING: [{ value: 'ONGOING', label: 'Start repair' }],
  ONGOING: [{ value: 'COMPLETED', label: 'Mark complete' }, { value: 'ADDITIONAL_QUOTE', label: 'Request additional quote' }],
  ADDITIONAL_QUOTE: [{ value: 'ONGOING', label: 'Resume repair' }],
};

// For ACCIDENT_REPAIR jobs, expose a direct "Repair completed" action at any
// active status — on transition to COMPLETED the workshop PATCH also flips the
// matching accident case section to 'Repair Completed'.
export function transitionsFor(job: WorkshopJob): StatusTransition[] {
  const base = STATUS_TRANSITIONS[job.status] ?? [];
  if (job.repairType === 'ACCIDENT_REPAIR' && ['CHECK_IN', 'PENDING', 'ONGOING', 'ADDITIONAL_QUOTE'].includes(job.status)) {
    const hasCompleted = base.some((t) => t.value === 'COMPLETED');
    const extra = hasCompleted ? [] : [{ value: 'COMPLETED', label: 'Mark repair completed' }];
    // Also rename the default 'Mark complete' → 'Mark repair completed' for accident repairs
    const relabeled = base.map((t) => t.value === 'COMPLETED' ? { ...t, label: 'Mark repair completed' } : t);
    return [...relabeled, ...extra];
  }
  return base;
}

export const REPAIR_TYPES = [
  { value: 'SERVICING', label: 'Servicing' },
  { value: 'ACCIDENT_REPAIR', label: 'Accident repair' },
  { value: 'LTA_INSPECTION', label: 'LTA inspection' },
  { value: 'GENERAL_REPAIR', label: 'General repair' },
  { value: 'BODY_WORK', label: 'Body work' },
];

/** Display label for a stored repair type code ("BODY_WORK" → "Body work"). */
export function repairTypeLabel(code: string): string {
  return REPAIR_TYPES.find((t) => t.value === code)?.label ?? statusLabel(code);
}

export type GroupBy = '' | 'workshop' | 'cce';

export const GROUP_OPTIONS: { value: GroupBy; label: string }[] = [
  { value: '', label: 'None' },
  { value: 'workshop', label: 'Workshop' },
  { value: 'cce', label: 'CCE' },
];

/** Days in workshop: check-in → completion for completed jobs, check-in → now for active ones. */
export function durationDays(j: Pick<WorkshopJob, 'checkedInAt' | 'completedAt'>): number {
  const end = j.completedAt ? new Date(j.completedAt).getTime() : Date.now();
  return Math.max(0, (end - new Date(j.checkedInAt).getTime()) / 86_400_000);
}

/** Days in workshop for display: "<1d" under a day, "1.1d" under 10 days, "12d" beyond. */
export function formatDurationDays(days: number): string {
  if (!Number.isFinite(days) || days < 1) return '<1d';
  const oneDecimal = Math.round(days * 10) / 10;
  return oneDecimal >= 10 ? `${Math.round(days)}d` : `${oneDecimal.toFixed(1)}d`;
}

/** Sectioned rendering: label === null means a single flat (ungrouped) list. */
export interface DisplayGroup {
  key: string;
  label: string | null;
  items: WorkshopJob[];
  /** Size of the whole group when `items` is one page of it (band count). */
  total?: number;
}

export function groupJobs(jobs: WorkshopJob[], groupBy: GroupBy): DisplayGroup[] {
  if (!groupBy) return [{ key: '__all', label: null, items: jobs }];
  const map = new Map<string, WorkshopJob[]>();
  for (const j of jobs) {
    const key = groupBy === 'workshop' ? j.workshopName : (j.vehicle.cceOwner || 'Unassigned');
    const list = map.get(key);
    if (list) list.push(j);
    else map.set(key, [j]);
  }
  return [...map.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([label, items]) => ({ key: label, label, items }));
}

/** Draft values for the "Check-in Vehicle to Workshop" form (state lives in the page). */
export interface CheckInDraft {
  vehicleNumber: string;
  workshopName: string;
  repairType: string;
  mileageIn: string;
  wsNotes: string;
}

export type WorkshopListPhase = 'error' | 'loading' | 'empty' | 'ready';

export function workshopListPhase(args: {
  isError: boolean;
  isLoading: boolean;
  hasData: boolean;
  count: number;
}): WorkshopListPhase {
  if (args.isError) return 'error';
  if (args.isLoading && !args.hasData) return 'loading';
  if (args.count === 0) return 'empty';
  return 'ready';
}

export function workshopDescription(args: {
  isError: boolean;
  isLoading: boolean;
  hasData: boolean;
  isFiltering: boolean;
  count: number;
}): string {
  if (args.isLoading && !args.hasData) return '— jobs';
  if (args.isError) return 'Unable to load jobs';
  if (args.isFiltering) return `${fmtCount(args.count, 'job')} ${args.count === 1 ? 'matches' : 'match'} the filters`;
  return fmtCount(args.count, 'active job');
}

/** Tooltip shown on actions the current role may not perform. */
export const notPermitted = (allowed: boolean): string | undefined =>
  (allowed ? undefined : 'Not permitted for your role');

export function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}
