'use client';

import { fmtTime } from '@/lib/format/date';
import { DISABLED_CONTROL } from '@/components/ui/controlStates';
import { cn } from '@/lib/utils';
import { RECEIPT_COLUMNS } from './DayReceiptRows';
import { isFailureReviewed } from './ledger.helpers';
import type { LedgerLine } from './types';

type JobLine = Extract<LedgerLine, { kind: 'JOB' }>;

/**
 * Evidence under a failed visit's pay line: who marked it failed, when, and
 * why — what the CCE judges the $2 on. It is paid unless deducted; OK records
 * that the CCE reviewed it and let it stand (DEDUCT on the line above takes
 * it back with a reason).
 */
export function DayReceiptFailureRow({
  line,
  canEdit,
  reviewing,
  onReview,
}: {
  line: JobLine;
  canEdit: boolean;
  reviewing: boolean;
  onReview: (line: JobLine) => void;
}) {
  const f = line.failure;
  if (!f) return null;
  const reviewed = isFailureReviewed(line);
  const reviewedNote = f.reviewedAt
    ? `Reviewed by ${f.reviewedBy ?? 'CCE'} · ${fmtTime(f.reviewedAt)}`
    : line.deductions.length > 0
      ? 'Reviewed — deducted below'
      : 'Paid unless deducted — check the reason, then OK or Deduct.';
  return (
    <tr className="text-xs">
      <td className="border-t border-dashed border-[var(--status-danger-border)] bg-[var(--status-danger-bg)]/40 px-2 py-1.5 pl-6" colSpan={RECEIPT_COLUMNS - 1}>
        <span aria-hidden className="mr-1 text-[var(--status-danger-fg)]">⤷</span>
        <span className="font-semibold text-ink">Failed {fmtTime(f.at)}</span>
        {f.by && <span className="text-neutral-600"> by {f.by}</span>}
        <span className="mx-1.5 text-neutral-500">·</span>
        <span className="italic text-neutral-700">{f.reason ? `“${f.reason}”` : 'No reason given'}</span>
        <span className={`ml-3 text-xs ${reviewed ? 'text-[var(--status-success-fg)]' : 'text-[var(--status-warning-fg)]'}`}>
          {reviewedNote}
        </span>
      </td>
      <td className="border-t border-dashed border-[var(--status-danger-border)] bg-[var(--status-danger-bg)]/40 px-2 py-1.5 text-right">
        {canEdit && !reviewed && (
          <button
            type="button"
            onClick={() => onReview(line)}
            disabled={reviewing}
            aria-label={`Keep the failed visit pay for ${line.jobRef ?? 'this job'}`}
            className={cn('interactive touch-hit rounded-sm px-1.5 py-px text-xs font-bold text-[var(--status-success-fg)] hover:bg-[var(--color-success)]/10', DISABLED_CONTROL, 'disabled:bg-transparent disabled:border-transparent')}
          >
            OK ✓
          </button>
        )}
      </td>
    </tr>
  );
}
