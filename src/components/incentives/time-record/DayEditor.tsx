'use client';

import { FieldShell } from '@/components/ui/form/LockedAdornment';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Button from '@/components/ui/Button';
import { toast } from '@/components/ui/Toast';
import { fmtDate } from '@/lib/format/date';
import {
  putAdjustment,
  type ApiResponse,
  type DayReceipt,
  type TimesheetDay,
} from './types';
import { DayReceiptTable, ReceiptStatus } from './DayReceiptTable';

async function fetchDayReceipt(mobileUserId: string, date: string): Promise<ApiResponse<DayReceipt>> {
  const res = await fetch(`/api/incentives/timesheet/day?mobileUserId=${encodeURIComponent(mobileUserId)}&date=${date}`);
  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as Partial<ApiResponse<DayReceipt>>;
    throw new Error(err.error ?? `Failed to load day (HTTP ${res.status})`);
  }
  const body = (await res.json()) as ApiResponse<DayReceipt>;
  if (!body.success) throw new Error(body.error ?? 'Failed to load day');
  return body;
}

/**
 * Per-day editor row — opens when the CCE clicks a day (same concept as the
 * detailing planner's expandable rows). Shows the day's receipt (every job
 * report, Daily WD / Saturday, roster duty line with its deductions and the
 * gross / deductions / net) and lets the CCE key remarks and time overrides.
 * The whole-day deduction fields stay only for legacy rows — new deductions
 * are keyed per line from the receipt.
 */
export default function DayEditor({
  email,
  mobileUserId,
  day,
  colSpan,
  canEdit,
  onClose,
}: {
  email: string;
  mobileUserId: string;
  day: TimesheetDay;
  colSpan: number;
  canEdit: boolean;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [remarks, setRemarks] = useState(day.remarks ?? '');
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [deduction, setDeduction] = useState(day.incentiveDeduction > 0 ? String(day.incentiveDeduction) : '');
  const [deductionRemarks, setDeductionRemarks] = useState(day.deductionRemarks ?? '');

  const receiptQuery = useQuery<ApiResponse<DayReceipt>>({
    queryKey: ['timesheet-day', mobileUserId, day.date],
    queryFn: () => fetchDayReceipt(mobileUserId, day.date),
    staleTime: 30_000,
  });
  const receipt = receiptQuery.data?.data;

  const mutation = useMutation({
    mutationFn: () => {
      const dedNum = deduction.trim() === '' ? null : Number(deduction);
      if (dedNum != null && (!Number.isFinite(dedNum) || dedNum < 0)) {
        throw new Error('Deduction must be a positive amount');
      }
      const body: Record<string, unknown> = {
        kind: 'adjustment',
        email,
        date: day.date,
        remarks: remarks.trim() || null,
        incentiveDeduction: dedNum,
        deductionRemarks: deductionRemarks.trim() || null,
      };
      if (start) body.startOverride = start;
      if (end) body.endOverride = end;
      return putAdjustment(body);
    },
    onSuccess: () => {
      toast.success('Day updated');
      void queryClient.invalidateQueries({ queryKey: ['timesheet'] });
      void queryClient.invalidateQueries({ queryKey: ['timesheet-day'] });
      onClose();
    },
    onError: (e: unknown) => toast.error(e instanceof Error ? e.message : 'Save failed'),
  });

  const field = 'kit-text-field w-full rounded border border-[var(--color-warm-border)] bg-surface-raised px-2 [--field-padding:0.5rem] py-1.5 text-sm';
  const label = 'mb-1 block text-xs font-medium text-neutral-600';
  const showLegacy = day.incentiveDeduction > 0 || deduction.trim() !== '';

  return (
    <tr>
      <td colSpan={colSpan} className="border-b border-[var(--color-warm-border)] bg-[var(--color-cream)]/70 px-4 py-3">
        <div className="mb-3">
          <p className="mb-1 text-xs font-medium text-neutral-600">
            Day receipt · {fmtDate(day.date)}
          </p>
          <ReceiptStatus query={receiptQuery} receipt={receipt} />
          {receipt && receipt.lines.length > 0 && (
            <DayReceiptTable receipt={receipt} email={email} canEdit={canEdit} />
          )}
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <label className="col-span-2 block text-xs">
            <span className={label}>Remarks (shift / off)</span>
            <FieldShell locked={!canEdit}>
              <input type="text" maxLength={500} value={remarks} onChange={(e) => setRemarks(e.target.value)} className={field} placeholder="e.g. A shift – Nani / Off" disabled={!canEdit} />
            </FieldShell>
          </label>
          <label className="block text-xs">
            <span className={label}>Time in override</span>
            <FieldShell locked={!canEdit}>
              <input type="time" value={start} onChange={(e) => setStart(e.target.value)} className={field} disabled={!canEdit} />
            </FieldShell>
          </label>
          <label className="block text-xs">
            <span className={label}>Time out override</span>
            <FieldShell locked={!canEdit}>
              <input type="time" value={end} onChange={(e) => setEnd(e.target.value)} className={field} disabled={!canEdit} />
            </FieldShell>
          </label>
          {showLegacy && (
            <LegacyDeductionFields
              deduction={deduction}
              deductionRemarks={deductionRemarks}
              canEdit={canEdit}
              onDeduction={setDeduction}
              onRemarks={setDeductionRemarks}
              fieldCls={field}
              labelCls={label}
            />
          )}
        </div>
        <div className="mt-3 flex items-center justify-between gap-3">
          <p className="text-xs text-neutral-500">
            {showLegacy
              ? 'Clear the legacy whole-day deduction once it has been re-keyed against a line above.'
              : 'Deduct from a specific line in the receipt — deductions follow the line into the totals and the Excel statement.'}
          </p>
          <span className="flex shrink-0 gap-2">
            <Button variant="secondary" size="sm" onClick={onClose}>Cancel</Button>
            {canEdit && (
              <Button size="sm" onClick={() => mutation.mutate()} disabled={mutation.isPending}>
                {mutation.isPending ? 'Saving…' : 'Save day'}
              </Button>
            )}
          </span>
        </div>
      </td>
    </tr>
  );
}

function LegacyDeductionFields({
  deduction,
  deductionRemarks,
  canEdit,
  onDeduction,
  onRemarks,
  fieldCls,
  labelCls,
}: {
  deduction: string;
  deductionRemarks: string;
  canEdit: boolean;
  onDeduction: (v: string) => void;
  onRemarks: (v: string) => void;
  fieldCls: string;
  labelCls: string;
}) {
  return (
    <>
      <label className="block text-xs">
        <span className={labelCls}>Whole-day deduction (SGD) (legacy)</span>
        <FieldShell locked={!canEdit}>
          <input
            type="number" min="0" step="0.01"
            value={deduction}
            onChange={(e) => onDeduction(e.target.value)}
            className={fieldCls}
            placeholder="0.00"
            disabled={!canEdit}
          />
        </FieldShell>
      </label>
      <label className="col-span-2 block text-xs sm:col-span-3">
        <span className={labelCls}>Legacy deduction remarks</span>
        <FieldShell locked={!canEdit}>
          <input
            type="text" maxLength={500}
            value={deductionRemarks}
            onChange={(e) => onRemarks(e.target.value)}
            className={fieldCls}
            placeholder="e.g. job disputed / claim keyed twice"
            disabled={!canEdit}
          />
        </FieldShell>
      </label>
    </>
  );
}
