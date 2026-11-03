/* ----------------------------------------------------------------------------
 * WhatsApp customer status update for a workshop job: builds the message,
 * opens the WhatsApp chat picker pre-filled with it (same group-friendly
 * `wa.me/?text=` pattern as SendToRunnerModal) and fire-and-forget logs the
 * send via POST /api/workshop/[id]/customer-update.
 * -------------------------------------------------------------------------- */

import { TENANT } from '@/lib/tenant';
import { fmtDate } from '@/lib/format/date';

export interface CustomerUpdateJob {
  id: string;
  workshopName: string;
  status: string;
  estimatedReadyAt: string | null;
  notes: string | null;
  vehicle: { vehicleNumber: string };
}

const HUMAN_STATUS: Record<string, string> = {
  CHECK_IN: 'Checked in to workshop',
  PENDING: 'Pending parts',
  ONGOING: 'Repair in progress',
  ADDITIONAL_QUOTE: 'Pending additional quote approval',
  COMPLETED: 'Repair completed',
  CANCELLED: 'Cancelled',
};

export function buildCustomerMessage(job: CustomerUpdateJob): string {
  const statusLabel = HUMAN_STATUS[job.status] ?? job.status.replace(/_/g, ' ');
  const estReady = job.estimatedReadyAt ? fmtDate(job.estimatedReadyAt) : 'TBA';
  const lines = [
    `*${TENANT.name} Workshop Update*`,
    `Vehicle: ${job.vehicle.vehicleNumber}`,
    `Workshop: ${job.workshopName}`,
    `Status: ${statusLabel}`,
    `Est. ready: ${estReady}`,
  ];
  if (job.notes) lines.push(`Notes: ${job.notes}`);
  return lines.join('\n');
}

export function sendCustomerUpdate(job: CustomerUpdateJob): void {
  const message = buildCustomerMessage(job);

  // Fire-and-forget audit log — must not block the WhatsApp handoff.
  fetch(`/api/workshop/${job.id}/customer-update`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ message }),
  }).catch((err: unknown) => console.error('workshop customer update log failed', err));

  // No phone in the wa.me URL: WhatsApp opens its chat picker so the user
  // can choose the customer chat (or group) to share with.
  window.open(`https://wa.me/?text=${encodeURIComponent(message)}`, '_blank', 'noopener,noreferrer');
}
