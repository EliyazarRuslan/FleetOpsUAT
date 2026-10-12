'use client';

import StatusBadge from '@/components/ui/StatusBadge';
import { RowActions } from '@/components/ui/table';
import { fmtSgTime } from '@/lib/sgTime';
import { RECEIPT_COLUMNS } from './DayReceiptRows';
import { plural } from '@/lib/format/number';
import { fmtMoney } from './ledger.helpers';
import type { LedgerLine, LineAmendment, LinePendingDelta } from './types';

type JobLine = Extract<LedgerLine, { kind: 'JOB' }>;
type DeltaDecision = 'approve' | 'reject';

const SUB = 'border-t border-dashed border-[var(--color-warm-border)] bg-[var(--color-cream)]/40 px-2 py-1 pl-6 text-xs';

/** One hop of the revision chain: who, when, old → new, why. */
function AmendmentRow({ amendment: a }: { amendment: LineAmendment }) {
  return (
    <tr>
      <td className={SUB} colSpan={RECEIPT_COLUMNS}>
        <span aria-hidden className="mr-1 text-[var(--color-primary-dark)]">↳</span>
        <span className="font-semibold text-charcoal">amended {a.fromDetails} → {a.toDetails}</span>
        {a.by && <span className="text-neutral-600"> · {a.by}</span>}
        <span className="text-neutral-500"> · {fmtSgTime(a.at)}</span>
        {a.via && <span className="ml-1 rounded-sm bg-neutral-100 px-1 py-px text-xs text-neutral-500">{a.via}</span>}
        <span className="mx-1.5 text-neutral-300">·</span>
        <span className="italic text-neutral-700">“{a.reason}”</span>
      </td>
    </tr>
  );
}

/** What the extra details were — the CCR's reason for a No. of Detail above 1. */
function DetailReasonRow({ reason }: { reason: string }) {
  return (
    <tr>
      <td className={SUB} colSpan={RECEIPT_COLUMNS}>
        <span aria-hidden className="mr-1 text-[var(--color-primary-dark)]">↳</span>
        <span className="italic text-neutral-700">{`details: “${reason}”`}</span>
      </td>
    </tr>
  );
}

/** The CCR's free-text remarks on the effective report. */
function RemarksRow({ remarks }: { remarks: string }) {
  return (
    <tr>
      <td className={SUB} colSpan={RECEIPT_COLUMNS}>
        <span aria-hidden className="mr-1 text-neutral-400">↳</span>
        <span className="text-neutral-600">remarks: {remarks}</span>
      </td>
    </tr>
  );
}

/** The top-up claim raised after approval, with Approve / Reject for deciders while it is PENDING. */
function DeltaRow({ delta, canDecide, deciding, onDecide }: {
  delta: LinePendingDelta;
  canDecide: boolean;
  deciding: boolean;
  onDecide: (deltaId: number, decision: DeltaDecision) => void;
}) {
  const sign = delta.detailsDelta > 0 ? '+' : '';
  return (
    <tr className="text-xs">
      <td className={`${SUB} font-semibold text-charcoal`} colSpan={RECEIPT_COLUMNS - 2}>
        <span aria-hidden className="mr-1 text-[var(--color-warning)]">↳</span>
        <span className="tabular-nums">{`${sign}${delta.detailsDelta} ${plural(Math.abs(delta.detailsDelta), 'detail')} · $${fmtMoney(Math.abs(delta.amountDelta))}`}</span>
        <StatusBadge status={delta.approvalStatus} size="sm" className="ml-2" />
        <span className="ml-2 font-normal italic text-neutral-600">“{delta.reason}”</span>
      </td>
      <td className={`${SUB} text-right`} colSpan={2}>
        {canDecide && delta.approvalStatus === 'PENDING' && (
          <RowActions
            ariaLabel={`Actions for the ${sign}${delta.detailsDelta} detail top-up`}
            primary={{ label: 'Approve', ariaLabel: 'Approve delta', disabled: deciding, onClick: () => onDecide(delta.id, 'approve') }}
            items={[{ label: 'Reject', ariaLabel: 'Reject delta', danger: true, disabled: deciding, onClick: () => onDecide(delta.id, 'reject') }]}
          />
        )}
      </td>
    </tr>
  );
}

/**
 * Evidence under an amended job line: every hop of the revision chain (who,
 * when, old → new, why), the detail-count reason, the CCR's remarks, and — when the claim was already
 * approved — the PENDING top-up the approver signs separately.
 */
export function DayReceiptAmendmentRows({ line, canDecide, deciding, onDecide }: {
  line: JobLine;
  canDecide: boolean;
  deciding: boolean;
  onDecide: (deltaId: number, decision: DeltaDecision) => void;
}) {
  const amendments = line.amendments ?? [];
  const delta = line.pendingDelta;
  if (amendments.length === 0 && !line.detailReason && !line.remarks && !delta) return null;
  return (
    <>
      {amendments.map((a, i) => <AmendmentRow key={`${line.id}-amend-${i}`} amendment={a} />)}
      {line.detailReason && <DetailReasonRow reason={line.detailReason} />}
      {line.remarks && <RemarksRow remarks={line.remarks} />}
      {delta && <DeltaRow delta={delta} canDecide={canDecide} deciding={deciding} onDecide={onDecide} />}
    </>
  );
}
