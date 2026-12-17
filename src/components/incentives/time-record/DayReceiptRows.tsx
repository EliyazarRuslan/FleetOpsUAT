'use client';

import StatusBadge from '@/components/ui/StatusBadge';
import { fmtDate } from '@/lib/format/date';
import { fmtMoney, isFailureReviewed, lineLabel, lineRemaining } from './ledger.helpers';
import type { IncentiveCategory, LedgerDeduction, LedgerLine } from './types';

/* ------------------------------------------------------------------ *
 * Row primitives for the day receipt: one job line, one incentive line
 * (Daily WD / Saturday / roster duty), the struck deduction rows beneath a
 * line, and the legacy whole-day deduction. Pure presentational.
 * ------------------------------------------------------------------ */

// Headers wrap below xl so the receipt fits inside the day row at 1024px.
export const TH = 'px-1.5 py-1.5 text-xs font-semibold text-neutral-600 xl:whitespace-nowrap xl:px-2';
export const TD = 'border-t border-[var(--color-warm-border)] px-1.5 py-1.5 text-sm xl:px-2';
/** Below xl the category tag stacks under the line label; the Type column keeps its slot (colSpans stay fixed) but goes empty. */
export const TYPE_IN_COLUMN = 'hidden xl:inline';
export const TYPE_STACKED = 'mt-1 block xl:hidden';
/** Job No. · Type · Vehicle · Start · OT · No. of Detail · Major · Detail×$2 · Trip · Amount · action */
export const RECEIPT_COLUMNS = 11;

export function CategoryTag({ category }: { category: IncentiveCategory }) {
  return (
    <span
      className={`whitespace-nowrap rounded px-1.5 py-px text-xs font-medium ${
        category === 'RECOVERY'
          ? 'bg-[var(--color-primary)]/15 text-[var(--color-primary-accessible)]'
          : 'bg-neutral-100 text-neutral-600'
      }`}
    >
      {category === 'RECOVERY' ? 'Recovery' : 'Detailing'}
    </span>
  );
}

type JobLine = Extract<LedgerLine, { kind: 'JOB' }>;

/** FAILED + Review/Reviewed chips beside a failed visit's job ref. */
export function FailureChips({ line }: { line: JobLine }) {
  if (!line.failure) return null;
  const reviewed = isFailureReviewed(line);
  return (
    <span className="ml-2 inline-flex items-center gap-1 align-middle">
      <StatusBadge status="Failed" size="sm" />
      <StatusBadge tone={reviewed ? 'success' : 'warning'} size="sm">{reviewed ? 'Reviewed' : 'Review'}</StatusBadge>
    </span>
  );
}

/** Red "Deduct" text button at the end of a line; hidden without edit rights or when nothing is left. */
export function DeductButton({ line, canEdit, onDeduct }: { line: LedgerLine; canEdit: boolean; onDeduct: (line: LedgerLine) => void }) {
  if (!canEdit || lineRemaining(line) <= 0) return null;
  return (
    <button
      type="button"
      onClick={() => onDeduct(line)}
      aria-label={`Deduct from ${lineLabel(line)}`}
      className="interactive touch-hit rounded-sm px-1.5 py-px text-xs font-semibold text-[var(--status-danger-fg)] hover:bg-[var(--status-danger-bg)]"
    >
      Deduct
    </button>
  );
}

/** Line amount with a strike-through gross when deductions apply. */
export function LineAmount({ line }: { line: LedgerLine }) {
  const remaining = lineRemaining(line);
  if (line.deductions.length === 0) {
    return <span className="font-semibold tabular-nums">{line.amount > 0 ? fmtMoney(line.amount) : '—'}</span>;
  }
  return (
    <span className="inline-flex flex-col items-end leading-tight">
      <span className="text-xs text-neutral-500 line-through tabular-nums">{fmtMoney(line.amount)}</span>
      <span className="font-semibold text-ink tabular-nums">{fmtMoney(remaining)}</span>
    </span>
  );
}

/** "CRSVC00310-02": the job ref plus the visit number on multi-visit jobs. */
export function JobRefLabel({ line }: { line: JobLine }) {
  const seq = line.visitSeq ?? 0;
  return (
    <>
      {line.jobRef ?? '—'}
      {seq > 0 && <span className="text-neutral-500">-{String(seq).padStart(2, '0')}</span>}
    </>
  );
}

/** Gold "Amended" chip beside a job ref whose claim was revised after submission. */
export function AmendedChip({ line }: { line: JobLine }) {
  if (!line.amendments?.length) return null;
  return (
    <span title="This claim was amended" className="ml-2 inline-flex align-middle">
      <StatusBadge tone="info" size="sm">Amended</StatusBadge>
    </span>
  );
}

export function JobLineRow({ line, canEdit, onDeduct }: { line: JobLine; canEdit: boolean; onDeduct: (line: LedgerLine) => void }) {
  return (
    <tr className={line.failure ? 'bg-[var(--status-danger-bg)]/30' : undefined}>
      <td className={`${TD} tabular-nums text-xs`}>
        <span className="whitespace-nowrap"><JobRefLabel line={line} /></span>
        <AmendedChip line={line} />
        <FailureChips line={line} />
        <span className={TYPE_STACKED}><CategoryTag category={line.category} /></span>
      </td>
      <td className={TD}><span className={TYPE_IN_COLUMN}><CategoryTag category={line.category} /></span></td>
      <td className={`${TD} text-xs`}>{line.vehicleNumber ?? ''}</td>
      <td className={`${TD} text-center tabular-nums`}>{line.startTime ?? ''}</td>
      <td className={`${TD} text-center text-xs tabular-nums`}>{line.otStart && line.otEnd ? `${line.otStart}–${line.otEnd}` : ''}</td>
      <td className={`${TD} text-center tabular-nums`}>{line.numDetails > 0 ? line.numDetails : ''}</td>
      <td className={`${TD} text-right tabular-nums`}>{line.majorClaimAmount > 0 ? fmtMoney(line.majorClaimAmount) : ''}</td>
      <td className={`${TD} text-right tabular-nums`}>{line.detailAmount > 0 ? fmtMoney(line.detailAmount) : ''}</td>
      <td className={`${TD} text-right tabular-nums`}>{line.tripAllowance > 0 ? fmtMoney(line.tripAllowance) : ''}</td>
      <td className={`${TD} text-right`}><LineAmount line={line} /></td>
      <td className={`${TD} text-right`}><DeductButton line={line} canEdit={canEdit} onDeduct={onDeduct} /></td>
    </tr>
  );
}

const INCENTIVE_ICON: Readonly<Record<'DAILY_WD' | 'SATURDAY' | 'ROSTER_DUTY', string>> = {
  DAILY_WD: 'WD',
  SATURDAY: 'Sat',
  ROSTER_DUTY: 'Duty',
};

export function IncentiveLineRow({ line, canEdit, onDeduct }: { line: Exclude<LedgerLine, { kind: 'JOB' }>; canEdit: boolean; onDeduct: (line: LedgerLine) => void }) {
  return (
    <tr className="bg-[var(--color-cream)]/40">
      <td className={`${TD} whitespace-nowrap`}>
        <span className="rounded-sm bg-[var(--color-primary)]/15 px-1.5 py-px text-xs font-semibold text-[var(--color-primary-accessible)]">
          {INCENTIVE_ICON[line.kind]}
        </span>
        <span className={TYPE_STACKED}><CategoryTag category={line.category} /></span>
      </td>
      <td className={TD}><span className={TYPE_IN_COLUMN}><CategoryTag category={line.category} /></span></td>
      <td className={TD} colSpan={7}>
        <span className="font-medium text-ink">{lineLabel(line)}</span>
        {line.evidence.note && <span className="ml-2 text-xs text-neutral-500">{line.evidence.note}</span>}
        {line.evidence.jobRefs.map((ref) => (
          <span key={ref} className="ml-1 rounded-sm bg-neutral-100 px-1.5 py-px tabular-nums text-xs text-neutral-500">{ref}</span>
        ))}
      </td>
      <td className={`${TD} text-right`}><LineAmount line={line} /></td>
      <td className={`${TD} text-right`}><DeductButton line={line} canEdit={canEdit} onDeduct={onDeduct} /></td>
    </tr>
  );
}

/** One struck deduction beneath its line: −$x · reason · by · when, with × to remove. */
export function DeductionRow({ deduction, canEdit, onDelete }: { deduction: LedgerDeduction; canEdit: boolean; onDelete: (d: LedgerDeduction) => void }) {
  return (
    <tr className="text-xs">
      <td className="border-t border-dashed border-[var(--status-danger-border)] bg-[var(--status-danger-bg)]/40 px-2 py-1 pl-6 text-[var(--status-danger-fg)]" colSpan={RECEIPT_COLUMNS - 2}>
        <span className="mr-2 font-semibold tabular-nums">{fmtMoney(-deduction.amount)}</span>
        <span className="rounded-sm border border-[var(--status-danger-border)] bg-surface-raised px-2 py-px text-xs font-semibold text-[var(--status-danger-fg)]">{deduction.remarks}</span>
        <span className="ml-2 text-neutral-500">
          {deduction.byName ? `by ${deduction.byName}` : ''}{deduction.at ? ` · ${fmtDate(deduction.at)}` : ''}
        </span>
      </td>
      <td className="border-t border-dashed border-[var(--status-danger-border)] bg-[var(--status-danger-bg)]/40 px-2 py-1 text-right font-semibold text-[var(--status-danger-fg)] tabular-nums">
        {fmtMoney(-deduction.amount)}
      </td>
      <td className="border-t border-dashed border-[var(--status-danger-border)] bg-[var(--status-danger-bg)]/40 px-2 py-1 text-right">
        {canEdit && (
          <button
            type="button"
            onClick={() => onDelete(deduction)}
            aria-label={`Remove deduction of ${fmtMoney(deduction.amount)}`}
            className="interactive touch-hit rounded-sm p-0.5 text-neutral-500 hover:bg-[var(--status-danger-bg)] hover:text-[var(--status-danger-fg)]"
          >
            <svg className="size-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        )}
      </td>
    </tr>
  );
}

/** The old whole-day deduction (fc_timesheet_adjustments) until it is re-keyed as a line deduction. */
export function LegacyDayDeductionRow({ deduction }: { deduction: LedgerDeduction }) {
  return (
    <tr className="text-xs">
      <td className={`${TD} text-[var(--status-danger-fg)]`} colSpan={RECEIPT_COLUMNS - 2}>
        <StatusBadge tone="warning" size="sm" className="mr-2">Legacy</StatusBadge>
        Whole-day deduction{deduction.remarks ? ` — ${deduction.remarks}` : ''}
        <span className="ml-2 text-neutral-500">Migrate: deduct the specific line above, then clear the legacy field below.</span>
      </td>
      <td className={`${TD} text-right font-semibold text-[var(--status-danger-fg)] tabular-nums`}>{fmtMoney(-deduction.amount)}</td>
      <td className={TD} />
    </tr>
  );
}
