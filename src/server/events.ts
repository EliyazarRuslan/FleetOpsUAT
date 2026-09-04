import { emitEvent } from './socket';
import { notifyWorkflow } from './workflow/notify';

/**
 * Push real-time events to all connected clients.
 * Call these from API routes after mutations succeed.
 */

export function pushBreakdownNew(data: { id: string; vehicleNumber: string; severity: string; urgency: string | null }) {
  emitEvent('breakdown:new', data);
}

export function pushStatusChanged(data: { vehicleId: string; vehicleNumber?: string; from: string | null; to: string }) {
  emitEvent('status:changed', data);
}

export function pushJobCreated(data: { id: string; title: string; jobType: string }) {
  emitEvent('job:created', data);
}

export function pushJobUpdated(data: { id: string }) {
  emitEvent('job:updated', data);
}

export function pushDetailingAdded(data: {
  id: string;
  vehicleNumber: string | null;
  timeSlot: string;
  effectiveSlot: string;
  movedToWaitlist: boolean;
  addedBy: string;
  addedById: number;
  date: string;
}) {
  emitEvent('detailing:added', data);
}

export function pushRunnerUpdate(data: {
  jobId: string;
  token: string;
  status: string;
  createdAt: string;
}) {
  emitEvent('runner:update', data);
}

/**
 * Earnings Ledger — an employee's monthly time record changed (adjustment,
 * deduction, incentive-row save, or a Breakdown Roster day/rate/adjustment
 * write for that month). `email` is null for roster writes, which touch every
 * rostered employee's sheet for `month` (yyyy-mm). Clients invalidate the
 * ['timesheet'] and ['timesheet-day'] queries.
 *
 * API routes run in the Next.js process where the socket `io` singleton is
 * null (see workflow/notify.ts), so this also posts through the cross-process
 * bridge; the in-process emit is kept for parity with the other push helpers.
 */
export function pushTimesheetUpdated(data: { email: string | null; month: string }) {
  emitEvent('timesheet:updated', data);
  notifyWorkflow('timesheet:updated', data);
}
