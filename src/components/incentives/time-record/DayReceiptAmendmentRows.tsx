'use client';

import { fmtSgTime } from '@/lib/sgTime';
import { RECEIPT_COLUMNS } from './DayReceiptRows';
import { fmtMoney } from './ledger.helpers';
import type { LedgerLine, LineAmendment, LinePendingDelta } from './types';

type JobLine = Extract<LedgerLine, { kind: 'JOB' }>;
type DeltaDecision = 'approve' | 'reject';

const SUB = 'border-t border-dashed border-[var(--color-warm-border)] bg-[var(--color-cream)]/40 px-2 py-1 pl-6 text-xs';
const CHIP = 'rounded-sm px-1.5 py-px text-3xs font-bold uppercase tracking-[var(--tracking-label)]';
const DECIDE = `interactive ${CHIP} disabled:opacity-50`;

/** One hop of the revision chain: who, when, old → new, why. */
function AmendmentRow({ amendment: a }: { amendment: LineAmendment }) {
  return (
    <tr>
      <td className={SUB} colSpan={RECEIPT_COLUMNS}>
        <span aria-hidden className="mr-1 text-[var(--color-primary-dark)]">↳</span>
        <span className="font-semibold text-ink">amended {a.fromDetails} → {a.toDetails}</span>
        {a.by && <span className="text-neutral-600"> · {a.by}</span>}
        <span className="text-neutral-500"> · {fmtSgTime(a.at)}</span>
        {a.via && <span className="ml-1 rounded-sm bg-neutral-100 px-1 py-px text-3xs uppercase text-neutral-500">{a.via}</span>}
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
      <td className={`${SUB} font-semibold text-ink`} colSpan={RECEIPT_COLUMNS - 2}>
        <span aria-hidden className="mr-1 text-[var(--status-warning-fg)]">↳</span>
        <span className="tabular-nums">{`${sign}${delta.detailsDelta} detail · $${fmtMoney(Math.abs(delta.amountDelta))}`}</span>
        <span className={`ml-2 ${CHIP} bg-[var(--color-warning)]/10 text-[var(--status-warning-fg)]`}>{delta.approvalStatus}</span>
        <span className="ml-2 font-normal italic text-neutral-600">“{delta.reason}”</span>
      </td>
      <td className={`${SUB} text-right`} colSpan={2}>
        {canDecide && delta.approvalStatus === 'PENDING' && (
          <span className="inline-flex gap-2">
            <button
              type="button"
              disabled={deciding}
              onClick={() => onDecide(delta.id, 'approve')}
              aria-label="Approve delta"
              className={`${DECIDE} text-[var(--status-success-fg)] hover:bg-[var(--color-success)]/10`}
            >
              Approve
            </button>
            <button
              type="button"
              disabled={deciding}
              onClick={() => onDecide(delta.id, 'reject')}
              aria-label="Reject delta"
              className={`${DECIDE} text-[var(--status-danger-fg)] hover:bg-[var(--status-danger-bg)]`}
            >
              Reject
            </button>
          </span>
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
