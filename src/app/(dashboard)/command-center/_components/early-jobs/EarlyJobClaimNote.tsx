'use client';

import { fmtMoney } from '@/lib/format/number';
import { useEarlyJobs } from '../../_lib/earlyJobs';
import EarlyJobRow from './EarlyJobRow';
import EarlyJobReasonDialog from './EarlyJobReasonDialog';
import { useEarlyJobRows } from './useEarlyJobRows';

/**
 * The job's Early Job inside Claim / Allowance — state and Depart time for
 * everyone, Traffic's controls for Traffic. Hidden when the job is not tagged.
 */
export default function EarlyJobClaimNote({ jobId, canDecide }: { jobId: string; canDecide: boolean }) {
  const { data } = useEarlyJobs({ jobId });
  const rows = useEarlyJobRows();
  const item = data?.items[0];
  if (!data || !item || item.state === 'UNTAGGED') return null;
  return (
    // flat-allow: shared with the completed-case drawer, where it stays a framed amber note; .flat-early-note makes it an amber band on flat pages
    <div className="flat-early-note mt-3 overflow-hidden rounded-lg border border-[color-mix(in_srgb,var(--status-warning-fg)_25%,transparent)] bg-surface-raised">
      <p className="label-th border-b border-[var(--color-warm-border)] px-4 py-1.5">
        Early Job · {fmtMoney(data.amount)} when departed before {data.cutoff}
      </p>
      <ul>
        <EarlyJobRow
          item={item}
          amount={data.amount}
          canDecide={canDecide}
          busy={rows.isBusy(item)}
          onAction={(action) => rows.act(item, action)}
          compact
        />
      </ul>
      {rows.pending && (
        <EarlyJobReasonDialog pending={rows.pending} amount={data.amount} onConfirm={rows.confirm} onCancel={rows.cancel} />
      )}
    </div>
  );
}
