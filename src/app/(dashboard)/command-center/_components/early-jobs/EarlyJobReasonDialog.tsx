'use client';

import ReasonDialog from '../ReasonDialog';
import type { PendingReason } from './useEarlyJobRows';

/** Restore (LATE) or untag after a Depart outcome — both need a reason for the history. */
export default function EarlyJobReasonDialog({ pending, amount, onConfirm, onCancel }: {
  pending: PendingReason;
  amount: number;
  onConfirm: (reason: string) => void;
  onCancel: () => void;
}) {
  const who = pending.item.ccrName ?? pending.item.ccrEmail ?? 'The CCR';
  const restore = pending.action === 'RESTORE';
  if (!restore && pending.item.jobClosed) {
    return (
      <ReasonDialog
        title={`Take back Early Job $${amount}`}
        message={`The job was ${pending.item.jobStatus === 'FAILED' ? 'failed' : 'cancelled'} after ${who} filed the $${amount}. Taking it back amends the filed claim (−$${amount}; a Finance delta if already approved). Give the reason — it shows on the job history.`}
        confirmLabel={`Take back $${amount}`}
        tone="danger"
        onConfirm={onConfirm}
        onCancel={onCancel}
      />
    );
  }
  return (
    <ReasonDialog
      title={restore ? `Restore Early Job $${amount}` : 'Untag Early Job'}
      message={restore
        ? `${who} departed late or started without Depart. Restoring pays the $${amount}; a filed claim is amended (+$${amount}). Give the reason — it shows on the job history.`
        : `${who} loses the $${amount} on this job. A filed claim is amended (−$${amount}; a Finance delta if already approved). Give the reason — it shows on the job history.`}
      confirmLabel={restore ? `Restore $${amount}` : 'Untag'}
      tone={restore ? 'primary' : 'danger'}
      onConfirm={onConfirm}
      onCancel={onCancel}
    />
  );
}
