'use client';

import { useEarlyStarts } from '../../_lib/earlyStarts';
import EarlyStartRow from './EarlyStartRow';
import EarlyStartDeclineDialog from './EarlyStartDeclineDialog';
import { useEarlyStartDecisions } from './useEarlyStartDecisions';

/**
 * Early-start visits on one job, inside Claim / Allowance — everyone sees the
 * state; Traffic gets the same controls as the board section.
 */
export default function EarlyStartClaimNote({ jobId, canDecide }: { jobId: string; canDecide: boolean }) {
  const { data } = useEarlyStarts({ jobId });
  const rows = useEarlyStartDecisions();
  const items = data?.items ?? [];
  if (!data || items.length === 0) return null;
  return (
    <div className="mt-3 overflow-hidden rounded-lg border border-[color-mix(in_srgb,var(--status-warning-fg)_25%,transparent)] bg-white">
      <p className="label-th border-b border-[var(--color-warm-border)] px-4 py-1.5">Early start · before {data.cutoff}</p>
      <ul className="divide-y divide-[var(--color-warm-border)]">
        {items.map((item) => (
          <EarlyStartRow
            key={item.key}
            item={item}
            amount={data.amount}
            canDecide={canDecide}
            busy={rows.isBusy(item)}
            onAuthorize={() => rows.authorize(item)}
            onDecline={() => rows.askDecline(item)}
            compact
          />
        ))}
      </ul>
      {rows.declining && (
        <EarlyStartDeclineDialog item={rows.declining} amount={data.amount} onConfirm={rows.confirmDecline} onCancel={rows.cancelDecline} />
      )}
    </div>
  );
}
