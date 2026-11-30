'use client';

import StatusBadge from '@/components/ui/StatusBadge';
import type { ClaimDelta, ClaimReport, ClaimSubmission } from '@/lib/claims/claimCardTypes';
import type { ReportExpense } from '@/lib/claims/reportExpenses';
import { fmtDateTime } from '@/lib/format/date';
import { fmtSgd } from '../_lib/plannerDisplay';

function fmtAt(iso: string | null): string {
  return fmtDateTime(iso, '—');
}

function fmtMoney(n: number | null): string {
  return n == null ? '—' : fmtSgd(n);
}

const signed = (n: number) => (n > 0 ? `+${n}` : `${n}`);
const plural = (n: number, word: string) => `${word}${Math.abs(n) === 1 ? '' : 's'}`;

/** Every hop of every report's chain, one line each — the chip's hover text. */
function chainTitle(s: ClaimSubmission): string {
  return s.reports
    .flatMap((r) => r.amendments)
    .map((a) => `${a.fromDetails} → ${a.toDetails} · ${a.by ?? '?'} · ${fmtAt(a.at)} · ${a.reason}`)
    .join('\n');
}

/** Small labelled value cell inside a submission row. */
function ClaimCell({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <span className="block text-xs font-medium leading-4 text-neutral-500">{label}</span>
      <span className="text-sm tabular-nums text-ink">{children}</span>
    </div>
  );
}

/** Top-ups / claw-backs raised when an approved claim was amended. */
function ClaimDeltaList({ deltas }: { deltas: ClaimDelta[] }) {
  if (deltas.length === 0) return null;
  return (
    <ul className="mt-1.5 space-y-0.5">
      {deltas.map((d) => (
        <li key={d.id} className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-neutral-600">
          <span className="font-semibold text-ink" aria-hidden="true">Δ</span>
          <span className="tabular-nums">{signed(d.detailsDelta)} {plural(d.detailsDelta, 'detail')}</span>
          <span aria-hidden="true">·</span>
          <span className="tabular-nums">{fmtMoney(d.amountDelta)}</span>
          <StatusBadge status={d.approvalStatus} size="sm" />
          {d.reason && <span className="italic text-neutral-500">“{d.reason}”</span>}
        </li>
      ))}
    </ul>
  );
}

const VEHICLE_ROLE: Record<NonNullable<ReportExpense['forVehicle']>, string> = {
  USER: 'user',
  REPLACEMENT: 'replacement',
};

/** "SMD6240J (replacement)" — the plate the expense was for, when filed. */
function expenseVehicle(e: ReportExpense): string | null {
  if (!e.vehicleNumber) return e.forVehicle ? VEHICLE_ROLE[e.forVehicle] : null;
  return e.forVehicle ? `${e.vehicleNumber} (${VEHICLE_ROLE[e.forVehicle]})` : e.vehicleNumber;
}

/** Vehicle expenses the CCR declared on the visit's form — type, amount, plate, flags, receipts. */
function ClaimExpenseList({ expenses }: { expenses: ReportExpense[] }) {
  if (expenses.length === 0) return null;
  return (
    <ul className="mt-0.5 space-y-0.5 pl-3" aria-label="Vehicle expenses">
      {expenses.map((e, i) => {
        const vehicle = expenseVehicle(e);
        return (
          <li
            // react-doctor-disable-next-line react-doctor/no-array-index-as-key -- filed JSON rows carry no id; two identical receipts are legitimately distinct rows and the list never reorders
            key={`${e.type}-${e.amount}-${i}`}
            className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-neutral-600"
          >
            <span className="font-semibold text-ink">Expense</span>
            <span>{e.type}</span>
            <span className="tabular-nums text-ink">{fmtSgd(e.amount)}</span>
            {vehicle && <span className="tabular-nums">{vehicle}</span>}
            <span>Billable {e.billableToCustomer ? 'yes' : 'no'}</span>
            <span>CCR claim {e.ccrClaim ? 'yes' : 'no'}</span>
            {e.photoUrls.map((url, n) => (
              <a
                key={url}
                href={url}
                target="_blank"
                rel="noopener noreferrer"
                className="interactive rounded px-0.5 font-semibold text-[var(--color-primary-accessible)] underline underline-offset-2"
              >
                Receipt{e.photoUrls.length > 1 ? ` ${n + 1}` : ''}
              </a>
            ))}
          </li>
        );
      })}
    </ul>
  );
}

/** Effective reports behind the submission, each with its Amend affordance. */
function ClaimReportList({ reports, canAmend, onAmend }: {
  reports: ClaimReport[];
  canAmend: boolean;
  onAmend: (r: ClaimReport) => void;
}) {
  if (reports.length === 0) return null;
  return (
    <ul className="mt-1.5 space-y-0.5">
      {reports.map((r) => (
        <li key={r.id} className="text-xs text-neutral-600">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span className="tabular-nums">
              {r.visitSeq != null ? `Visit ${r.visitSeq} · ` : ''}{r.numberOfDetail} {plural(r.numberOfDetail, 'detail')}
            </span>
            {r.remarks && <span className="italic text-neutral-500">“{r.remarks}”</span>}
            {canAmend && (
              <button
                type="button"
                onClick={() => onAmend(r)}
                className="interactive rounded px-1 text-xs font-semibold text-[var(--color-primary-accessible)] underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink/40"
                aria-label={`Amend claim${r.visitSeq != null ? ` for visit ${r.visitSeq}` : ''}`}
              >
                Amend
              </button>
            )}
          </div>
          {r.detailReason && <p className="pl-3 italic text-xs text-neutral-600">“{r.detailReason}”</p>}
          <ClaimExpenseList expenses={r.expenses ?? []} />
        </li>
      ))}
    </ul>
  );
}

function fmtOvertime(s: ClaimSubmission): string {
  if (!s.overtimeStart && !s.overtimeEnd) return '—';
  const hours = s.overtimeHours != null ? ` (${s.overtimeHours}h)` : '';
  return `${s.overtimeStart ?? '—'} – ${s.overtimeEnd ?? '—'}${hours}`;
}

/** Submitter, time, status and the amendment chip. */
function ClaimHeader({ s }: { s: ClaimSubmission }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <span className="text-xs font-semibold text-ink">{s.submittedBy ?? 'Unknown'}</span>
      <span className="text-xs tabular-nums text-neutral-500">{fmtAt(s.submittedAt)}</span>
      {s.approvalStatus && <StatusBadge status={s.approvalStatus} size="sm" />}
      {s.amendmentCount > 0 && (
        <span
          className="rounded-sm bg-[var(--color-primary)]/15 px-1.5 py-px text-xs font-bold text-[var(--color-primary-accessible)]"
          title={chainTitle(s)}
        >
          Amended ×{s.amendmentCount}
        </span>
      )}
      {s.approvedByName && <span className="text-xs text-neutral-500">by {s.approvedByName}</span>}
    </div>
  );
}

export default function ClaimSubmissionRow({ s, canAmend, onAmend }: {
  s: ClaimSubmission;
  canAmend: boolean;
  onAmend: (r: ClaimReport) => void;
}) {
  return (
    <div className="px-3 py-2">
      <ClaimHeader s={s} />
      <div className="mt-1.5 grid grid-cols-2 gap-x-4 gap-y-1.5 sm:grid-cols-4">
        <ClaimCell label="No. of details ($2)">{s.numDetails ?? '—'}</ClaimCell>
        <ClaimCell label="Major job claim">
          {s.majorClaimTier
            ? `${s.majorClaimTier}${s.majorClaimAmount != null ? ` · ${fmtMoney(s.majorClaimAmount)}` : ''}`
            : '—'}
        </ClaimCell>
        <ClaimCell label="Total trip allowance">{fmtMoney(s.tripAllowanceTotal)}</ClaimCell>
        <ClaimCell label="Overtime">{fmtOvertime(s)}</ClaimCell>
      </div>
      <ClaimReportList reports={s.reports} canAmend={canAmend} onAmend={onAmend} />
      <ClaimDeltaList deltas={s.deltas} />
      {s.overtimeReason && <p className="mt-1 text-xs italic text-neutral-500">OT: “{s.overtimeReason}”</p>}
      {s.rejectionReason && <p className="mt-1 text-xs italic text-[var(--status-danger-fg)]/80">Rejected: “{s.rejectionReason}”</p>}
    </div>
  );
}
