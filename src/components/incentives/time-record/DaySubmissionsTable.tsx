'use client';

import type { UseQueryResult } from '@tanstack/react-query';
import Spinner from '@/components/ui/spinner';
import type { ApiResponse, DaySubmission, DaySubmissions } from './types';

const fmt = (n: number): string => n.toFixed(2);

const TH = 'px-2 py-1.5 text-2xs font-semibold tracking-[var(--tracking-label)] text-neutral-500 uppercase';
const TD = 'border-t border-[var(--color-warm-border)] px-2 py-1.5 text-sm';

/* ------------------------------------------------------------------ *
 * Loading / error / empty states for the day's mobile submissions.
 * ------------------------------------------------------------------ */

export function SubmissionsStatus({
  query,
  sub,
}: {
  query: UseQueryResult<ApiResponse<DaySubmissions>>;
  sub: DaySubmissions | undefined;
}) {
  return (
    <>
      {query.isLoading && (
        <div className="flex justify-center py-4"><Spinner size="sm" /></div>
      )}
      {query.isError && (
        <p className="py-2 text-xs text-[var(--color-danger)]">
          {query.error instanceof Error ? query.error.message : 'Failed to load day'}
        </p>
      )}
      {sub && sub.reports.length === 0 && (
        <p className="py-2 text-xs text-neutral-500">No mobile reports submitted this day.</p>
      )}
    </>
  );
}

/* ------------------------------------------------------------------ *
 * The day's mobile submissions — what the CCR/SRT keyed in the app —
 * with the job + incentive totals and the pending deduction line.
 * ------------------------------------------------------------------ */

export function DaySubmissionsTable({
  sub,
  deductionNum,
  netIncentive,
  deductionRemarks,
  showDeduction,
}: {
  sub: DaySubmissions;
  deductionNum: number;
  netIncentive: number | null;
  deductionRemarks: string;
  showDeduction: boolean;
}) {
  return (
    <div className="overflow-x-auto rounded-lg border border-[var(--color-warm-border)] bg-white">
      <table className="w-full min-w-[760px] border-collapse">
        <thead>
          <tr className="bg-[var(--color-cream)]/80 text-left">
            <th className={TH}>Job No.</th>
            <th className={TH}>Type</th>
            <th className={TH}>Vehicle</th>
            <th className={`${TH} text-center`}>Start</th>
            <th className={`${TH} text-center`}>OT</th>
            <th className={`${TH} text-center`}>No. of Detail</th>
            <th className={`${TH} text-right`}>Major Claim $</th>
            <th className={`${TH} text-right`}>Detail × $2</th>
            <th className={`${TH} text-right`}>Trip Allow. $</th>
            <th className={`${TH} text-right`}>Incentive $</th>
          </tr>
        </thead>
        <tbody>
          {sub.reports.map((r) => (
            <SubmissionRow key={r.id} r={r} />
          ))}
          <tr className="bg-[var(--color-cream)]/60 font-semibold text-charcoal">
            <td className={TD} colSpan={5}>
              Total — {sub.totals.jobs} job{sub.totals.jobs === 1 ? '' : 's'}
              <span className="ml-1 text-xs font-normal text-neutral-500">
                ({sub.totals.detailingJobs} detailing · {sub.totals.recoveryJobs} recovery)
              </span>
            </td>
            <td className={TD} />
            <td className={TD} />
            <td className={TD} />
            <td className={`${TD} text-right tabular-nums`}>
              {sub.totals.tripAllowance > 0 ? fmt(sub.totals.tripAllowance) : ''}
            </td>
            <td className={`${TD} text-right tabular-nums`}>{fmt(sub.totals.incentiveAmount)}</td>
          </tr>
          {showDeduction && netIncentive != null && (
            <tr className="text-sm">
              <td className={`${TD} text-[var(--color-danger)]`} colSpan={9}>
                Less incentive deduction{deductionRemarks.trim() ? ` — ${deductionRemarks.trim()}` : ''}
              </td>
              <td className={`${TD} text-right font-semibold text-[var(--color-danger)] tabular-nums`}>
                −{fmt(deductionNum)}{' '}
                <span className="text-neutral-500">→ {fmt(netIncentive)}</span>
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

function SubmissionRow({ r }: { r: DaySubmission }) {
  return (
    <tr>
      <td className={`${TD} font-mono text-xs`}>{r.jobRef ?? '—'}</td>
      <td className={TD}>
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
      <td className={`${TD} text-xs`}>{r.vehicleNumber ?? ''}</td>
      <td className={`${TD} text-center tabular-nums`}>{r.startTime ?? ''}</td>
      <td className={`${TD} text-center text-xs tabular-nums`}>
        {r.otStart && r.otEnd ? `${r.otStart}–${r.otEnd}` : ''}
      </td>
      <td className={`${TD} text-center tabular-nums`}>
        {r.source === 'DETAILING_REPORT' ? r.numDetails : ''}
      </td>
      <td className={`${TD} text-right tabular-nums`}>
        {r.majorClaimAmount > 0 ? fmt(r.majorClaimAmount) : ''}
        {r.majorClaimTiers && (
          <span className="ml-1 text-3xs text-neutral-400">({r.majorClaimTiers})</span>
        )}
      </td>
      <td className={`${TD} text-right tabular-nums`}>{r.detailAmount > 0 ? fmt(r.detailAmount) : ''}</td>
      <td className={`${TD} text-right tabular-nums`}>{r.tripAllowance > 0 ? fmt(r.tripAllowance) : ''}</td>
      <td className={`${TD} text-right font-semibold tabular-nums`}>
        {r.incentiveAmount > 0 ? fmt(r.incentiveAmount) : '—'}
      </td>
    </tr>
  );
}
