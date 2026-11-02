'use client';

import { TENANT } from '@/lib/tenant';
interface CustomerUpdateJob {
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

function buildCustomerMessage(job: CustomerUpdateJob): string {
  const statusLabel = HUMAN_STATUS[job.status] ?? job.status.replace(/_/g, ' ');
  const estReady = job.estimatedReadyAt
    ? new Date(job.estimatedReadyAt).toLocaleDateString('en-SG', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Singapore' })
    : 'TBA';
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

/**
 * Per-row action: opens the WhatsApp chat picker pre-filled with a customer
 * status update (same group-friendly `wa.me/?text=` pattern as
 * SendToRunnerModal) and fire-and-forget logs the send via
 * POST /api/workshop/[id]/customer-update.
 */
export default function CustomerUpdateButton({ job }: { job: CustomerUpdateJob }) {
  function handleClick() {
    const message = buildCustomerMessage(job);

    // Fire-and-forget audit log — must not block the WhatsApp handoff.
    fetch(`/api/workshop/${job.id}/customer-update`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message }),
    }).catch(() => console.warn('customer update log failed'));

    // No phone in the wa.me URL: WhatsApp opens its chat picker so the user
    // can choose the customer chat (or group) to share with.
    window.open(`https://wa.me/?text=${encodeURIComponent(message)}`, '_blank', 'noopener,noreferrer');
  }

  return (
    <button
      type="button"
      onClick={handleClick}
      title="Send WhatsApp update to customer"
      aria-label={`Send WhatsApp customer update for ${job.vehicle.vehicleNumber}`}
      className="interactive inline-flex items-center gap-1 rounded-md border border-neutral-200 bg-surface-raised px-2 py-1.5 text-xs font-semibold text-neutral-600 hover:border-[var(--status-success-border)] hover:bg-[var(--status-success-bg)] hover:text-[var(--status-success-fg)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
    >
      <svg className="size-3.5" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path d="M12 2C6.48 2 2 6.48 2 12c0 1.76.46 3.42 1.27 4.86L2 22l5.26-1.38A9.96 9.96 0 0012 22c5.52 0 10-4.48 10-10S17.52 2 12 2zm5.42 14.18c-.23.66-1.36 1.27-1.9 1.33-.5.07-1.12.1-1.81-.12-.42-.13-.96-.32-1.65-.62-2.91-1.26-4.81-4.19-4.95-4.38-.15-.19-1.18-1.58-1.18-3.01 0-1.43.75-2.13 1.02-2.42.26-.29.58-.36.78-.36h.56c.18 0 .43-.07.67.52.24.58.82 2.01.9 2.16.07.15.12.32.02.52-.1.19-.15.31-.29.48-.14.17-.31.38-.44.51-.14.14-.29.29-.12.57.17.29.73 1.21 1.58 1.95 1.08.95 2 1.25 2.29 1.39.29.14.46.12.64-.07.19-.19.74-.85.94-1.15.19-.29.39-.24.64-.15.26.1 1.68.79 1.97.94.29.14.48.22.55.34.07.12.07.69-.16 1.35z" />
      </svg>
      Update
    </button>
  );
}
