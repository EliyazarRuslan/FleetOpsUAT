'use client';

import StatusBadge from '@/components/ui/StatusBadge';
import type { ClaimDelta, ClaimReport, ClaimSubmission } from '@/lib/claims/claimCardTypes';

function fmtAt(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-SG', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'Asia/Singapore',
  });
}

function fmtMoney(n: number | null): string {
  return n == null ? '—' : `$${n.toLocaleString('en-SG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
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
      <span className="block text-3xs font-semibold uppercase tracking-wider text-neutral-400">{label}</span>
      <span className="text-xs text-neutral-700 tabular-nums">{children}</span>
    </div>
  );
}

/** Top-ups / claw-backs raised when an approved claim was amended. */
function ClaimDeltaList({ deltas }: { deltas: ClaimDelta[] }) {
  if (deltas.length === 0) return null;
  return (
    <ul className="mt-1.5 space-y-0.5">
      {deltas.map((d) => (
        <li key={d.id} className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-2xs text-neutral-600">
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
        <li key={r.id} className="text-2xs text-neutral-600">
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
          {r.detailReason && <p className="pl-3 italic text-2xs text-neutral-600">“{r.detailReason}”</p>}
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
      <span className="text-2xs tabular-nums text-neutral-500">{fmtAt(s.submittedAt)}</span>
      {s.approvalStatus && <StatusBadge status={s.approvalStatus} size="sm" />}
      {s.amendmentCount > 0 && (
        <span
          className="rounded-sm bg-[var(--color-primary)]/15 px-1.5 py-px text-3xs font-bold uppercase text-[var(--color-primary-accessible)]"
          title={chainTitle(s)}
        >
          Amended ×{s.amendmentCount}
        </span>
      )}
      {s.approvedByName && <span className="text-2xs text-neutral-500">by {s.approvedByName}</span>}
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
        <ClaimCell label="No. of Detail ($2)">{s.numDetails ?? '—'}</ClaimCell>
        <ClaimCell label="Major Job Claim">
          {s.majorClaimTier
            ? `${s.majorClaimTier}${s.majorClaimAmount != null ? ` · ${fmtMoney(s.majorClaimAmount)}` : ''}`
            : '—'}
        </ClaimCell>
        <ClaimCell label="Total Trip Allowance">{fmtMoney(s.tripAllowanceTotal)}</ClaimCell>
        <ClaimCell label="Overtime">{fmtOvertime(s)}</ClaimCell>
      </div>
      <ClaimReportList reports={s.reports} canAmend={canAmend} onAmend={onAmend} />
      <ClaimDeltaList deltas={s.deltas} />
      {s.overtimeReason && <p className="mt-1 text-2xs italic text-neutral-500">OT: “{s.overtimeReason}”</p>}
      {s.rejectionReason && <p className="mt-1 text-2xs italic text-[var(--status-danger-fg)]/80">Rejected: “{s.rejectionReason}”</p>}
    </div>
  );
}
