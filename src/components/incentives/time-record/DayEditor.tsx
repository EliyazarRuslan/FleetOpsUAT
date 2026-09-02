'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Button from '@/components/ui/Button';
import Spinner from '@/components/ui/spinner';
import { toast } from '@/components/ui/Toast';
import {
  putAdjustment,
  type ApiResponse,
  type DaySubmissions,
  type TimesheetDay,
} from './types';

const fmt = (n: number): string => n.toFixed(2);

/**
 * Per-day editor row — opens when the CCE clicks a day (same concept as the
 * detailing planner's expandable rows). Shows the day's mobile submissions
 * (what the CCR/SRT keyed: job refs, claim tiers, No. of Detailing, OT) with
 * the day's job + incentive totals, and lets the CCE key remarks, time
 * overrides and an incentive deduction with its reason.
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
  const [deduction, setDeduction] = useState(
    day.incentiveDeduction > 0 ? String(day.incentiveDeduction) : '',
  );
  const [deductionRemarks, setDeductionRemarks] = useState(day.deductionRemarks ?? '');

  const submissionsQuery = useQuery<ApiResponse<DaySubmissions>>({
    queryKey: ['timesheet-day', mobileUserId, day.date],
    queryFn: async () => {
      const res = await fetch(
        `/api/incentives/timesheet/day?mobileUserId=${encodeURIComponent(mobileUserId)}&date=${day.date}`,
      );
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as Partial<ApiResponse<DaySubmissions>>;
        throw new Error(err.error ?? `Failed to load day (HTTP ${res.status})`);
      }
      const body = (await res.json()) as ApiResponse<DaySubmissions>;
      if (!body.success) throw new Error(body.error ?? 'Failed to load day');
      return body;
    },
    staleTime: 30_000,
  });
  const sub = submissionsQuery.data?.data;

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
      onClose();
    },
    onError: (e: unknown) => toast.error(e instanceof Error ? e.message : 'Save failed'),
  });

  const field = 'w-full rounded border border-[var(--color-warm-border)] bg-white px-2 py-1.5 text-sm';
  const label = 'mb-1 block text-3xs font-semibold tracking-[var(--tracking-label)] text-neutral-500 uppercase';
  const th = 'px-2 py-1.5 text-2xs font-semibold tracking-[var(--tracking-label)] text-neutral-500 uppercase';
  const td = 'border-t border-[var(--color-warm-border)] px-2 py-1.5 text-sm';

  const deductionNum = Number(deduction) || 0;
  const netIncentive = sub ? Math.max(sub.totals.incentiveAmount - deductionNum, 0) : null;

  return (
    <tr>
      <td colSpan={colSpan} className="border-b border-[var(--color-warm-border)] bg-[var(--color-cream)]/70 px-4 py-3">
        {/* The day's mobile submissions — what the CCR/SRT keyed in the app. */}
        <div className="mb-3">
          <p className="mb-1 text-3xs font-semibold tracking-[var(--tracking-label)] text-neutral-500 uppercase">
            Jobs submitted · {day.date}
          </p>
          {submissionsQuery.isLoading && (
            <div className="flex justify-center py-4"><Spinner size="sm" /></div>
          )}
          {submissionsQuery.isError && (
            <p className="py-2 text-xs text-[var(--color-danger)]">
              {submissionsQuery.error instanceof Error ? submissionsQuery.error.message : 'Failed to load day'}
            </p>
          )}
          {sub && sub.reports.length === 0 && (
            <p className="py-2 text-xs text-neutral-500">No mobile reports submitted this day.</p>
          )}
          {sub && sub.reports.length > 0 && (
            <div className="overflow-x-auto rounded-lg border border-[var(--color-warm-border)] bg-white">
              <table className="w-full min-w-[760px] border-collapse">
                <thead>
                  <tr className="bg-[var(--color-cream)]/80 text-left">
                    <th className={th}>Job No.</th>
                    <th className={th}>Type</th>
                    <th className={th}>Vehicle</th>
                    <th className={`${th} text-center`}>Start</th>
                    <th className={`${th} text-center`}>OT</th>
                    <th className={`${th} text-center`}>No. of Detail</th>
                    <th className={`${th} text-right`}>Major Claim $</th>
                    <th className={`${th} text-right`}>Detail × $2</th>
                    <th className={`${th} text-right`}>Trip Allow. $</th>
                    <th className={`${th} text-right`}>Incentive $</th>
                  </tr>
                </thead>
                <tbody>
                  {sub.reports.map((r) => (
                    <tr key={r.id}>
                      <td className={`${td} font-mono text-xs`}>{r.jobRef ?? '—'}</td>
                      <td className={td}>
                        <span
                          className={`rounded px-1.5 py-px text-3xs font-bold uppercase ${
                            r.category === 'RECOVERY'
                              ? 'bg-[var(--color-primary)]/15 text-[var(--color-primary-dark,#b47500)]'
                              : 'bg-neutral-100 text-neutral-600'
                          }`}
                        >
                          {r.category === 'RECOVERY' ? 'Recovery' : 'Detailing'}
                        </span>
                      </td>
                      <td className={`${td} text-xs`}>{r.vehicleNumber ?? ''}</td>
                      <td className={`${td} text-center tabular-nums`}>{r.startTime ?? ''}</td>
                      <td className={`${td} text-center text-xs tabular-nums`}>
                        {r.otStart && r.otEnd ? `${r.otStart}–${r.otEnd}` : ''}
                      </td>
                      <td className={`${td} text-center tabular-nums`}>
                        {r.source === 'DETAILING_REPORT' ? r.numDetails : ''}
                      </td>
                      <td className={`${td} text-right tabular-nums`}>
                        {r.majorClaimAmount > 0 ? fmt(r.majorClaimAmount) : ''}
                        {r.majorClaimTiers && (
                          <span className="ml-1 text-3xs text-neutral-400">({r.majorClaimTiers})</span>
                        )}
                      </td>
                      <td className={`${td} text-right tabular-nums`}>{r.detailAmount > 0 ? fmt(r.detailAmount) : ''}</td>
                      <td className={`${td} text-right tabular-nums`}>{r.tripAllowance > 0 ? fmt(r.tripAllowance) : ''}</td>
                      <td className={`${td} text-right font-semibold tabular-nums`}>
                        {r.incentiveAmount > 0 ? fmt(r.incentiveAmount) : '—'}
                      </td>
                    </tr>
                  ))}
                  <tr className="bg-[var(--color-cream)]/60 font-semibold text-charcoal">
                    <td className={td} colSpan={5}>
                      Total — {sub.totals.jobs} job{sub.totals.jobs === 1 ? '' : 's'}
                      <span className="ml-1 text-xs font-normal text-neutral-500">
                        ({sub.totals.detailingJobs} detailing · {sub.totals.recoveryJobs} recovery)
                      </span>
                    </td>
                    <td className={td} />
                    <td className={td} />
                    <td className={td} />
                    <td className={`${td} text-right tabular-nums`}>
                      {sub.totals.tripAllowance > 0 ? fmt(sub.totals.tripAllowance) : ''}
                    </td>
                    <td className={`${td} text-right tabular-nums`}>{fmt(sub.totals.incentiveAmount)}</td>
                  </tr>
                  {(deductionNum > 0 || day.incentiveDeduction > 0) && netIncentive != null && (
                    <tr className="text-sm">
                      <td className={`${td} text-[var(--color-danger)]`} colSpan={9}>
                        Less incentive deduction{deductionRemarks.trim() ? ` — ${deductionRemarks.trim()}` : ''}
                      </td>
                      <td className={`${td} text-right font-semibold text-[var(--color-danger)] tabular-nums`}>
                        −{fmt(deductionNum)}{' '}
                        <span className="text-neutral-500">→ {fmt(netIncentive)}</span>
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* CCE adjustments */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <label className="col-span-2 block text-xs">
            <span className={label}>Remarks (shift / off)</span>
            <input type="text" maxLength={500} value={remarks} onChange={(e) => setRemarks(e.target.value)} className={field} placeholder="A SHIFT - NANI / OFF" disabled={!canEdit} />
          </label>
          <label className="block text-xs">
            <span className={label}>Time In override</span>
            <input type="time" value={start} onChange={(e) => setStart(e.target.value)} className={field} disabled={!canEdit} />
          </label>
          <label className="block text-xs">
            <span className={label}>Time Out override</span>
            <input type="time" value={end} onChange={(e) => setEnd(e.target.value)} className={field} disabled={!canEdit} />
          </label>
          <label className="block text-xs">
            <span className={label}>Deduct incentives $</span>
            <input
              type="number" min="0" step="0.01"
              value={deduction}
              onChange={(e) => setDeduction(e.target.value)}
              className={field}
              placeholder="0.00"
              disabled={!canEdit}
            />
          </label>
          <label className="col-span-2 block text-xs sm:col-span-3">
            <span className={label}>Deduction remarks (why)</span>
            <input
              type="text" maxLength={500}
              value={deductionRemarks}
              onChange={(e) => setDeductionRemarks(e.target.value)}
              className={field}
              placeholder="e.g. job disputed / claim keyed twice"
              disabled={!canEdit}
            />
          </label>
        </div>
        <div className="mt-3 flex items-center justify-end">
          <span className="flex gap-2">
            <Button variant="secondary" size="sm" onClick={onClose}>Cancel</Button>
            {canEdit && (
              <Button size="sm" onClick={() => mutation.mutate()} disabled={mutation.isPending}>
                {mutation.isPending ? 'Saving…' : 'Save Day'}
              </Button>
            )}
          </span>
        </div>
      </td>
    </tr>
  );
}
