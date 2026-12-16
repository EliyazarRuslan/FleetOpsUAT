'use client';

import { fmtMoney } from '@/lib/format/number';
import ReasonDialog from '../ReasonDialog';
import type { PendingReason } from './useEarlyJobRows';

/** Restore (LATE) or untag after a Depart outcome — both need a reason for the history. */
export default function EarlyJobReasonDialog({ pending, amount, onConfirm, onCancel }: {
  pending: PendingReason;
  amount: number;
  onConfirm: (reason: string) => void;
  onCancel: () => void;
}) {
  const payment = fmtMoney(amount);
  const who = pending.item.ccrName ?? pending.item.ccrEmail ?? 'The CCR';
  const restore = pending.action === 'RESTORE';
  if (!restore && pending.item.jobClosed) {
    return (
      <ReasonDialog
        title={`Take back Early Job ${payment}`}
        message={`The job was ${pending.item.jobStatus === 'FAILED' ? 'failed' : 'cancelled'} after ${who} filed the ${payment}. Taking it back amends the filed claim (−${payment}; a Finance delta if already approved). Give the reason — it shows on the job history.`}
        confirmLabel={`Take back ${payment}`}
        tone="danger"
        onConfirm={onConfirm}
        onCancel={onCancel}
      />
    );
  }
  return (
    <ReasonDialog
      title={restore ? `Restore Early Job ${payment}` : 'Untag Early Job'}
      message={restore
        ? `${who} departed late or started without Depart. Restoring pays the ${payment}; a filed claim is amended (+${payment}). Give the reason — it shows on the job history.`
        : `${who} loses the ${payment} on this job. A filed claim is amended (−${payment}; a Finance delta if already approved). Give the reason — it shows on the job history.`}
      confirmLabel={restore ? `Restore ${payment}` : 'Untag'}
      tone={restore ? 'primary' : 'danger'}
      onConfirm={onConfirm}
      onCancel={onCancel}
    />
  );
}
