'use client';

import ReasonDialog from '../ReasonDialog';
import type { EarlyStartItem } from '../../_lib/earlyStarts';

/** Decline (PENDING) or withdraw (AUTHORIZED) — both need a reason the CCR will see. */
export default function EarlyStartDeclineDialog({ item, amount, onConfirm, onCancel }: {
  item: EarlyStartItem;
  amount: number;
  onConfirm: (reason: string) => void;
  onCancel: () => void;
}) {
  const withdraw = item.state === 'AUTHORIZED';
  const who = item.ccrName ?? item.ccrEmail ?? 'this CCR';
  return (
    <ReasonDialog
      title={withdraw ? `Withdraw early-start $${amount}` : `Decline early-start $${amount}`}
      message={withdraw
        ? `Removes the $${amount} from ${who}'s claim. If Finance already approved it, a −$${amount} amendment goes to Finance.`
        : `${who} will not get the $${amount} for this visit. Give the reason — it shows on the job history.`}
      confirmLabel={withdraw ? 'Withdraw' : 'Decline'}
      tone="danger"
      onConfirm={onConfirm}
      onCancel={onCancel}
    />
  );
}
