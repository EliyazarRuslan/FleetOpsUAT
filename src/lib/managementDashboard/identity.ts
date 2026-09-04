/**
 * Job identity rules shared by every Management Dashboard fold.
 *
 * MIRROR: `isRecoveryJob` in `src/server/timesheet/assignments.ts` applies the
 * same rule for the timesheet. This copy exists because `src/lib/**` must not
 * import from `src/server/**`; change both together.
 */
import type { JobCategory } from './types';

/** Terminal statuses — everything else (including NULL) counts as open. */
export const TERMINAL_STATUSES = ['COMPLETED', 'CANCELLED', 'FAILED'] as const;

/** BREAKDOWN planner slot or a CRSR job ref → Recovery; everything else Detailing. */
export function categoryOf(ref: string | null, slot: string | null): JobCategory {
  const isRecovery =
    String(slot ?? '').trim().toUpperCase() === 'BREAKDOWN' ||
    String(ref ?? '').trim().toUpperCase().startsWith('CRSR');
  return isRecovery ? 'RECOVERY' : 'DETAILING';
}

/** Normalised status, '' when absent. */
export const statusOf = (status: string | null): string => String(status ?? '').trim().toUpperCase();

/** Not completed, cancelled or failed — i.e. still in the pipeline. */
export function isOpenStatus(status: string | null): boolean {
  return !(TERMINAL_STATUSES as readonly string[]).includes(statusOf(status));
}
