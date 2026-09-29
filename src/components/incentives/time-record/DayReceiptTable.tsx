'use client';

import { useState } from 'react';
import { useMutation, useQueryClient, type UseQueryResult } from '@tanstack/react-query';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import Spinner from '@/components/ui/spinner';
import { toast } from '@/components/ui/Toast';
import DeductDialog from './DeductDialog';
import { DayReceiptFailureRow } from './DayReceiptFailureRow';
import {
  DeductionRow,
  IncentiveLineRow,
  JobLineRow,
  LegacyDayDeductionRow,
  RECEIPT_COLUMNS,
  TD,
  TH,
} from './DayReceiptRows';
import { fmtMoney } from './ledger.helpers';
import { putAdjustment, type ApiResponse, type DayReceipt, type LedgerDeduction, type LedgerLine } from './types';

/* ------------------------------------------------------------------ *
 * Loading / error / empty states for the day receipt.
 * ------------------------------------------------------------------ */

export function ReceiptStatus({ query, receipt }: { query: UseQueryResult<ApiResponse<DayReceipt>>; receipt: DayReceipt | undefined }) {
  return (
    <>
      {query.isLoading && <div className="flex justify-center py-4"><Spinner size="sm" /></div>}
      {query.isError && (
        <p className="py-2 text-xs text-[var(--color-danger)]">
          {query.error instanceof Error ? query.error.message : 'Failed to load day'}
        </p>
      )}
      {receipt && receipt.lines.length === 0 && (
        <p className="py-2 text-xs text-neutral-500">Nothing earned this day — no jobs assigned or submitted, not rostered.</p>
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
    <div className="overflow-x-auto rounded-lg border border-[var(--color-warm-border)] bg-white">
      <table className="w-full min-w-[820px] border-collapse">
        <ReceiptHead />
        <tbody>
          {receipt.lines.map((line) => (
            <LineWithDeductions
              key={line.id}
              line={line}
              canEdit={canEdit}
              onDeduct={setDeducting}
              onDelete={setRemoving}
              reviewing={reviewMutation.isPending}
              onReview={reviewMutation.mutate}
            />
          ))}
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
        description={removing ? `−$${fmtMoney(removing.amount)} · ${removing.remarks}. The line goes back to its full amount.` : undefined}
        confirmLabel="Remove"
        variant="danger"
        loading={removeMutation.isPending}
      />
    </div>
  );
}

function ReceiptHead() {
  return (
    <thead>
      <tr className="bg-[var(--color-cream)]/80 text-left">
        <th className={TH}>Line</th>
        <th className={TH}>Type</th>
        <th className={TH}>Vehicle</th>
        <th className={`${TH} text-center`}>Start</th>
        <th className={`${TH} text-center`}>OT</th>
        <th className={`${TH} text-center`}>No. of Detail</th>
        <th className={`${TH} text-right`}>Major Claim $</th>
        <th className={`${TH} text-right`}>Detail × $2</th>
        <th className={`${TH} text-right`}>Trip Allow. $</th>
        <th className={`${TH} text-right`}>Amount $</th>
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
}: {
  line: LedgerLine;
  canEdit: boolean;
  onDeduct: (line: LedgerLine) => void;
  onDelete: (d: LedgerDeduction) => void;
  reviewing: boolean;
  onReview: (line: LedgerLine) => void;
}) {
  return (
    <>
      {line.kind === 'JOB' ? (
        <>
          <JobLineRow line={line} canEdit={canEdit} onDeduct={onDeduct} />
          <DayReceiptFailureRow line={line} canEdit={canEdit} reviewing={reviewing} onReview={onReview} />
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

const FOOT = `${TD} font-semibold text-charcoal`;

function ReceiptFooter({ receipt }: { receipt: DayReceipt }) {
  const { totals } = receipt;
  const jobsNote = `${totals.jobs} job${totals.jobs === 1 ? '' : 's'} · ${totals.detailingJobs} detailing · ${totals.recoveryJobs} recovery`;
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
        <tr className="bg-[var(--color-cream)]/60 text-[var(--color-danger)]">
          <td className={`${TD} font-semibold`} colSpan={RECEIPT_COLUMNS - 2}>Deductions</td>
          <td className={`${TD} text-right font-semibold tabular-nums`}>−{fmtMoney(totals.deductions)}</td>
          <td className={TD} />
        </tr>
      )}
      <tr className="bg-[var(--color-cream)] text-charcoal">
        <td className="border-t-2 border-charcoal px-2 py-1.5 text-sm font-extrabold" colSpan={RECEIPT_COLUMNS - 2}>Net for the day</td>
        <td className="border-t-2 border-charcoal px-2 py-1.5 text-right text-sm font-extrabold tabular-nums">{fmtMoney(totals.net)}</td>
        <td className="border-t-2 border-charcoal" />
      </tr>
    </>
  );
}
