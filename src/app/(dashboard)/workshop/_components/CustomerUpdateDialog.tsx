'use client';

import ConfirmDialog from '@/components/ui/ConfirmDialog';
import { buildCustomerMessage, sendCustomerUpdate, type CustomerUpdateJob } from './customerUpdate';

/** Shows the exact WhatsApp text before it is sent to the customer. */
export default function CustomerUpdateDialog({ job, onClose }: { job: CustomerUpdateJob; onClose: () => void }) {
  const message = buildCustomerMessage(job);
  return (
    <ConfirmDialog
      open
      variant="info"
      title={`Send update for ${job.vehicle.vehicleNumber}?`}
      description="WhatsApp opens with this message so you can pick the customer chat."
      confirmLabel="Send on WhatsApp"
      onClose={onClose}
      onConfirm={() => {
        sendCustomerUpdate(job);
        onClose();
      }}
    >
      <pre
        aria-label="Message preview"
        className="max-h-64 overflow-y-auto whitespace-pre-wrap break-words rounded-lg border border-[var(--color-warm-border)] bg-[var(--color-muted-bg)] p-3 font-sans text-sm text-charcoal"
      >
        {message}
      </pre>
    </ConfirmDialog>
  );
}
