import { emitEvent } from './socket';

/**
 * Push real-time events to all connected clients.
 * Call these from API routes after mutations succeed.
 */

export function pushBreakdownNew(data: { id: string; vehicleNumber: string; severity: string; urgency: string | null }) {
  emitEvent('breakdown:new', data);
}

export function pushBreakdownUpdated(data: { id: string; status: string; recoveryStatus?: string | null }) {
  emitEvent('breakdown:updated', data);
}

export function pushStatusChanged(data: { vehicleId: string; vehicleNumber?: string; from: string | null; to: string }) {
  emitEvent('status:changed', data);
}

export function pushJobCreated(data: { id: string; title: string; jobType: string }) {
  emitEvent('job:created', data);
}

export function pushJobUpdated(data: { id: string; status: string }) {
  emitEvent('job:updated', data);
}

export function pushWorkshopUpdated(data: { id: string; vehicleNumber: string; status: string }) {
  emitEvent('workshop:updated', data);
}

export function pushFleetUpdated(data: { vehicleId: string }) {
  emitEvent('fleet:updated', data);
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
