'use client';

import { useState } from 'react';
import { useMutation, useQueryClient, type UseQueryResult } from '@tanstack/react-query';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import EmptyState from '@/components/ui/EmptyState';
import Spinner from '@/components/ui/spinner';
import { toast } from '@/components/ui/Toast';
import { DayReceiptAmendmentRows } from './DayReceiptAmendmentRows';
import { DayReceiptFailureRow } from './DayReceiptFailureRow';
import DeductDialog from './DeductDialog';
import DeltaRejectDialog from './DeltaRejectDialog';
import {
  DeductionRow,
  IncentiveLineRow,
  JobLineRow,
  LegacyDayDeductionRow,
  RECEIPT_COLUMNS,
  TD,
  TH,
} from './DayReceiptRows';
import { fmtCount } from '@/lib/format/number';
import { fmtMoney, groupedLines } from './ledger.helpers';
import { putAdjustment, putDeltaDecision, type ApiResponse, type DayReceipt, type LedgerDeduction, type LedgerLine } from './types';

type DeltaDecision = 'approve' | 'reject';
type DeltaDecisionInput = { id: number; decision: DeltaDecision; reason?: string };

/* ------------------------------------------------------------------ *
 * Loading / error / empty states for the day receipt.
 * ------------------------------------------------------------------ */

export function ReceiptStatus({ query, receipt }: { query: UseQueryResult<ApiResponse<DayReceipt>>; receipt: DayReceipt | undefined }) {
  return (
    <>
      {query.isLoading && <div className="flex justify-center py-4"><Spinner size="sm" /></div>}
      {query.isError && (
        <p className="py-2 text-xs text-[var(--status-danger-fg)]">
          {query.error instanceof Error ? query.error.message : 'Failed to load day'}
        </p>
      )}
      {receipt && receipt.lines.length === 0 && (
        <EmptyState compact bare title="Nothing earned this day" description="No jobs assigned or submitted, not rostered." />
      )}
    </>
  );
}

/* ------------------------------------------------------------------ *
 * The day receipt: every line the CCR/SRT earned that day (job reports,
 * Daily WD / Saturday, roster duty) with its deductions struck beneath it,
 * then Gross / Deductions / Net. Deduct + × are gated by the edit permission.
 * ------------------------------------------------------------------ */

export function DayReceiptTable({
  receipt,
  email,
  canEdit,
}: {
  receipt: DayReceipt;
  email: string;
  canEdit: boolean;
}) {
  const queryClient = useQueryClient();
  const [deducting, setDeducting] = useState<LedgerLine | null>(null);
  const [removing, setRemoving] = useState<LedgerDeduction | null>(null);
  const [rejectingDelta, setRejectingDelta] = useState<number | null>(null);
  const deltaMutation = useDeltaDecision(() => setRejectingDelta(null));
  const onDecide = (id: number, decision: DeltaDecision) =>
    decision === 'approve' ? deltaMutation.mutate({ id, decision }) : setRejectingDelta(id);

  const removeMutation = useMutation({
    mutationFn: (d: LedgerDeduction) => putAdjustment({ kind: 'deduction-delete', email, id: d.id }),
    onSuccess: () => {
      toast.success('Deduction removed');
      setRemoving(null);
      void queryClient.invalidateQueries({ queryKey: ['timesheet'] });
      void queryClient.invalidateQueries({ queryKey: ['timesheet-day'] });
    },
    onError: (e: unknown) => toast.error(e instanceof Error ? e.message : 'Remove failed'),
  });

  // Failed visit's pay line: CCE reviewed the reason and keeps the pay.
  const reviewMutation = useMutation({
    mutationFn: (line: LedgerLine) => putAdjustment({ kind: 'failure-review', email, reportId: line.id }),
    onSuccess: () => {
      toast.success('Failed visit reviewed — pay kept');
      void queryClient.invalidateQueries({ queryKey: ['timesheet'] });
      void queryClient.invalidateQueries({ queryKey: ['timesheet-day'] });
    },
    onError: (e: unknown) => toast.error(e instanceof Error ? e.message : 'Review failed'),
  });

  return (
    <div className="overflow-x-auto rounded-lg border border-[var(--color-warm-border)] bg-surface-raised">
      <table className="w-full border-collapse xl:min-w-[820px]">
        <ReceiptHead />
        <tbody>
          {groupedLines(receipt.lines).map((item) =>
            item.kind === 'group' ? (
              <JobGroupRow key={`group-${item.ref}`} jobRef={item.ref} visits={item.visits} />
            ) : (
              <LineWithDeductions
                key={item.line.id}
                line={item.line}
                canEdit={canEdit}
                onDeduct={setDeducting}
                onDelete={setRemoving}
                reviewing={reviewMutation.isPending}
                onReview={reviewMutation.mutate}
                deciding={deltaMutation.isPending}
                onDecide={onDecide}
              />
            ),
          )}
          {receipt.dayDeduction && <LegacyDayDeductionRow deduction={receipt.dayDeduction} />}
          <ReceiptFooter receipt={receipt} />
        </tbody>
      </table>

      {deducting && (
        <DeductDialog line={deducting} email={email} date={receipt.date} onClose={() => setDeducting(null)} />
      )}
      <ConfirmDialog
        open={removing != null}
        onClose={() => setRemoving(null)}
        onConfirm={() => removing && removeMutation.mutate(removing)}
        title="Remove this deduction?"
        description={removing ? `${fmtMoney(-removing.amount)} · ${removing.remarks}. The line goes back to its full amount.` : undefined}
        confirmLabel="Remove"
        variant="danger"
        loading={removeMutation.isPending}
      />
      <DeltaRejectDialog
        key={rejectingDelta ?? 'closed'}
        deltaId={rejectingDelta}
        loading={deltaMutation.isPending}
        onClose={() => setRejectingDelta(null)}
        onConfirm={(id, reason) => deltaMutation.mutate({ id, decision: 'reject', reason })}
      />
    </div>
  );
}

/** Approve / reject a PENDING claim delta; refreshes the receipt, month grid and claims list. */
function useDeltaDecision(onDone: () => void) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, decision, reason }: DeltaDecisionInput) => putDeltaDecision(id, decision, reason),
    onSuccess: (_data, { decision }) => {
      toast.success(decision === 'approve' ? 'Delta approved — top-up added' : 'Delta rejected');
      onDone();
      void queryClient.invalidateQueries({ queryKey: ['timesheet'] });
      void queryClient.invalidateQueries({ queryKey: ['timesheet-day'] });
      void queryClient.invalidateQueries({ queryKey: ['job-claims'] });
    },
    onError: (e: unknown) => toast.error(e instanceof Error ? e.message : 'Decision failed'),
  });
}

/** "CRSVC00310 · 2 visits" band above the first visit line of a multi-visit job. */
function JobGroupRow({ jobRef, visits }: { jobRef: string; visits: number }) {
  return (
    <tr className="bg-neutral-50">
      <td className={`${TD} tabular-nums text-xs font-semibold text-neutral-600`} colSpan={RECEIPT_COLUMNS}>
        {jobRef} · {visits} visits
      </td>
    </tr>
  );
}

function ReceiptHead() {
  return (
    <thead>
      <tr className="bg-[var(--color-cream)]/80 text-left">
        <th className={TH}>Line</th>
        <th className={TH}><span className="sr-only xl:not-sr-only">Type</span></th>
        <th className={TH}>Vehicle</th>
        <th className={`${TH} text-center`}>Start</th>
        <th className={`${TH} text-center`}>OT</th>
        <th className={`${TH} text-center`}>No. of Detail</th>
        <th className={`${TH} text-right`}>Major claim (SGD)</th>
        <th className={`${TH} text-right`}>Detail × SGD 2</th>
        <th className={`${TH} text-right`}>Trip allow. (SGD)</th>
        <th className={`${TH} text-right`}>Amount (SGD)</th>
        <th className={`${TH} w-16`} aria-label="Actions" />
      </tr>
    </thead>
  );
}

function LineWithDeductions({
  line,
  canEdit,
  onDeduct,
  onDelete,
  reviewing,
  onReview,
  deciding,
  onDecide,
}: {
  line: LedgerLine;
  canEdit: boolean;
  onDeduct: (line: LedgerLine) => void;
  onDelete: (d: LedgerDeduction) => void;
  reviewing: boolean;
  onReview: (line: LedgerLine) => void;
  deciding: boolean;
  onDecide: (deltaId: number, decision: DeltaDecision) => void;
}) {
  return (
    <>
      {line.kind === 'JOB' ? (
        <>
          <JobLineRow line={line} canEdit={canEdit} onDeduct={onDeduct} />
          <DayReceiptFailureRow line={line} canEdit={canEdit} reviewing={reviewing} onReview={onReview} />
          <DayReceiptAmendmentRows line={line} canDecide={canEdit} deciding={deciding} onDecide={onDecide} />
        </>
      ) : (
        <IncentiveLineRow line={line} canEdit={canEdit} onDeduct={onDeduct} />
      )}
      {line.deductions.map((d) => (
        <DeductionRow key={d.id} deduction={d} canEdit={canEdit} onDelete={onDelete} />
      ))}
    </>
  );
}

const FOOT = `${TD} font-semibold text-ink`;

function ReceiptFooter({ receipt }: { receipt: DayReceipt }) {
  const { totals } = receipt;
  const jobsNote = `${fmtCount(totals.jobs, 'job')} · ${totals.detailingJobs} detailing · ${totals.recoveryJobs} recovery`;
  return (
    <>
      <tr className="bg-[var(--color-cream)]/60">
        <td className={FOOT} colSpan={RECEIPT_COLUMNS - 3}>
          Gross <span className="ml-1 text-xs font-normal text-neutral-500">({jobsNote})</span>
        </td>
        <td className={`${FOOT} text-right tabular-nums`}>{totals.tripAllowance > 0 ? fmtMoney(totals.tripAllowance) : ''}</td>
        <td className={`${FOOT} text-right tabular-nums`}>{fmtMoney(totals.gross)}</td>
        <td className={FOOT} />
      </tr>
      {totals.deductions > 0 && (
        <tr className="bg-[var(--color-cream)]/60 text-[var(--status-danger-fg)]">
          <td className={`${TD} font-semibold`} colSpan={RECEIPT_COLUMNS - 2}>Deductions</td>
          <td className={`${TD} text-right font-semibold tabular-nums`}>{fmtMoney(-totals.deductions)}</td>
          <td className={TD} />
        </tr>
      )}
      <tr className="bg-[var(--color-cream)] text-ink">
        <td className="border-t border-neutral-300 px-2 py-1.5 text-sm font-extrabold" colSpan={RECEIPT_COLUMNS - 2}>Net for the day</td>
        <td className="border-t border-neutral-300 px-2 py-1.5 text-right text-sm font-extrabold tabular-nums">{fmtMoney(totals.net)}</td>
        <td className="border-t border-neutral-300" />
      </tr>
    </>
  );
}
