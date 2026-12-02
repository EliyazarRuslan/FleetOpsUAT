import { emitEvent } from './socket';
import { notifyWorkflow } from './workflow/notify';

/** Deliver locally in server.ts, or bridge from the separate Next.js process. */
function publish(channel: string, payload: unknown): void {
  if (!emitEvent(channel, payload)) notifyWorkflow(channel, payload);
}

/**
 * Push real-time events to all connected clients.
 * Call these from API routes after mutations succeed.
 */

export function pushBreakdownNew(data: { id: string; vehicleNumber: string; severity: string; urgency: string | null }) {
  publish('breakdown:new', data);
}

export function pushStatusChanged(data: { vehicleId: string; vehicleNumber?: string; from: string | null; to: string }) {
  publish('status:changed', data);
}

export function pushJobCreated(data: { id: string; title: string; jobType: string }) {
  publish('job:created', data);
}

export function pushJobUpdated(data: { id: string }) {
  publish('job:updated', data);
}

/** Vendor portal: a workshop vendor marked the vehicle ready to collect. */
export function pushWorkshopReadyReturn(data: { detailingJobId: string | null; vehicleNumber: string | null; vendorName: string }) {
  publish('workshop:ready-return', data);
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
  publish('detailing:added', data);
}

/** Back-To-Back confirmed on a phone (2026-12-02): R handed back, B collected
 *  instead, A stays with the customer. Office toast + Needs-you listener. */
export function pushBackToBackCreated(data: {
  id: number;
  sourceJobId: string;
  bJobId: string;
  company: string;
  customerVehicle: string;
  plannedVehicle: string;
  actualVehicle: string;
  reason: string;
  /** Reason as one line (Other carries its text) — the office toast shows it. */
  reasonLine?: string;
}) {
  publish('backToBack:created', data);
}

export function pushRunnerUpdate(data: {
  jobId: string;
  token: string;
  status: string;
  createdAt: string;
}) {
  const { jobId, status, createdAt } = data;
  publish('runner:update', { jobId, status, createdAt });
}

/**
 * Earnings Ledger — an employee's monthly time record changed (adjustment,
 * deduction, incentive-row save, or a Breakdown Roster day/rate/adjustment
 * write for that month). `email` is null for roster writes, which touch every
 * rostered employee's sheet for `month` (yyyy-mm). Clients invalidate the
 * ['timesheet'] and ['timesheet-day'] queries.
 *
 * API routes run in the Next.js process where the socket `io` singleton is
 * null (see workflow/notify.ts), so publish uses the cross-process bridge.
 */
export function pushTimesheetUpdated(data: { email: string | null; month: string }) {
  publish('timesheet:updated', data);
}
