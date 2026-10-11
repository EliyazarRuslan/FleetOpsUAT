'use client';

import Button from '@/components/ui/Button';
import { RowActions, type RowAction } from '@/components/ui/table';
import type { CompletedJob } from './completedJobList.types';

const NOT_PERMITTED = 'Not permitted for your role';

interface Props {
  job: CompletedJob;
  canReopen: boolean;
  canApproveReopen: boolean;
  onReopen: (job: CompletedJob) => void;
  onReviewReopen: (job: CompletedJob) => void;
}

/**
 * Reopen (detailing rows only — recovery rows close through breakdown_cases,
 * which has no equivalent reopen) and "Review reopen" (screen readers hear
 * "Review reopen request for <plate>") when a CCR/SRT has asked for one — the
 * pending request leads. Kept on one line so the button never wraps. One action → a plain button;
 * two → button + "⋮".
 */
export default function CompletedJobRowActions({ job, canReopen, canApproveReopen, onReopen, onReviewReopen }: Props) {
  const plate = job.vehicleNumber ?? '';
  const reopen: RowAction | null =
    job.source === 'RECOVERY'
      ? null
      : { label: 'Reopen', ariaLabel: `Reopen job ${plate}`, onClick: () => onReopen(job), disabled: !canReopen };
  const review: RowAction | null =
    job.reopenStatus === 'PENDING'
      ? { label: 'Review reopen', ariaLabel: `Review reopen request for ${plate}`, onClick: () => onReviewReopen(job), disabled: !canApproveReopen }
      : null;
  const actions = [review, reopen].filter((a): a is RowAction => a !== null);

  if (actions.length === 0) return <span className="text-neutral-300">—</span>;

  return (
    // Not a control itself — it keeps clicks on the actions (and the portalled
    // "⋮" menu) from also opening the row's detail drawer.
    <span className="inline-flex items-center whitespace-nowrap" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
      {actions.length === 1 ? (
        <Button
          type="button"
          variant="command"
          size="compact"
          onClick={actions[0].onClick}
          disabled={actions[0].disabled}
          aria-label={actions[0].ariaLabel}
          title={actions[0].disabled ? NOT_PERMITTED : undefined}
        >
          {actions[0].label}
        </Button>
      ) : (
        <RowActions ariaLabel={`Actions for ${plate}`} primary={actions[0]} items={actions.slice(1)} />
      )}
    </span>
  );
}
