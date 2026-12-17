'use client';

import { fmtMoney } from '@/lib/format/number';
import { EARLY_JOB_AMOUNT } from '@/lib/claims/earlyStart';
import StatusBadge, { type StatusTone } from '@/components/ui/StatusBadge';
import Button from '@/components/ui/Button';
import type { DraftStatus, JobDraftRow } from '@/lib/aiJobs/draftRules';
import type { DraftRowState } from './draftRowState';
import { fmtDate } from '@/lib/format/date';
import { laneLabel } from './useDraftCreate';

const STATUS_BADGE: Record<DraftStatus, { tone: StatusTone; label: string }> = {
  ready: { tone: 'success', label: 'Ready' },
  warn: { tone: 'warning', label: 'Check' },
  needs: { tone: 'danger', label: 'Needs info' },
  blocked: { tone: 'danger', label: 'Blocked' },
  override: { tone: 'danger', label: 'Needs override' },
};

const REPL: Record<JobDraftRow['replacementDecision'], string> = { NEEDED: 'Replacement: Yes', NONE: 'Replacement: No', '': 'Replacement: ?' };

function PhaseBadge({ row, state }: { row: JobDraftRow; state: DraftRowState }) {
  switch (state.phase) {
    case 'created':
      return <StatusBadge tone="success" size="sm">{`Created · ${laneLabel(state.lane)}`}</StatusBadge>;
    case 'creating':
      return <StatusBadge tone="info" size="sm">Creating…</StatusBadge>;
    case 'failed':
      return <StatusBadge tone="danger" size="sm">Not created</StatusBadge>;
    default:
      return <StatusBadge tone={STATUS_BADGE[row.status].tone} size="sm">{STATUS_BADGE[row.status].label}</StatusBadge>;
  }
}

/** Edit saved the job under another plate and/or date than the draft showed. */
function savedAs(row: JobDraftRow, plate?: string, date?: string): string {
  return `Saved as ${plate ?? row.vehicleNumber} on ${fmtDate(date ?? row.date)}`;
}

function Reasons({ row, state }: { row: JobDraftRow; state: DraftRowState }) {
  const lines = [
    ...(row.missing.length ? [`Missing: ${row.missing.join(', ')}`] : []),
    ...row.notes,
    ...(state.phase === 'failed' ? [state.error] : []),
    ...(state.phase === 'created' && state.movedToWaitlist ? ['Server moved it to the Wait List (moved — slot full or past cut-off)'] : []),
    ...(state.phase === 'created' && (state.vehicleNumber || state.date) ? [savedAs(row, state.vehicleNumber, state.date)] : []),
  ];
  const unique = [...new Set(lines)];
  if (unique.length === 0) return null;
  return (
    <ul className="mt-1 space-y-0.5 text-xs text-neutral-600">
      {unique.map((l) => <li key={l}>{l}</li>)}
    </ul>
  );
}

/** Every other value the row will save, so nothing reaches the job unseen. */
function detailsOf(row: JobDraftRow): string {
  const replacement = [row.replacementVehicleModel, row.rplVehLocation && `at ${row.rplVehLocation}`].filter(Boolean).join(' ');
  return [
    row.username && `Customer ${row.username}`,
    row.userEmail,
    row.company,
    row.vehicleModel,
    row.jobPic && `Job PIC ${row.jobPic}`,
    replacement && `Replacement ${replacement}`,
    row.remarks && `Remarks: ${row.remarks}`,
  ]
    .filter(Boolean)
    .join(' · ');
}

interface DraftRowItemProps {
  row: JobDraftRow;
  state: DraftRowState;
  ticked: boolean;
  tickable: boolean;
  busy: boolean;
  /** A newer draft replaced this card: read-only, no tick box or Edit. */
  frozen?: boolean;
  onToggle: () => void;
  onEdit: () => void;
}

/** One draft job on the assistant's card: tick box, facts, status, reasons, Edit. */
export default function DraftRowItem({ row, state, ticked, tickable, busy, frozen = false, onToggle, onEdit }: DraftRowItemProps) {
  const created = state.phase === 'created';
  const actionable = !created && !frozen;
  const facts = [
    row.date ? fmtDate(row.date) : 'No date',
    laneLabel(row.timeSlot),
    row.jobTime && `Job Time ${row.jobTime}`,
    row.scope,
    row.workshop,
    REPL[row.replacementDecision],
  ].filter(Boolean);
  const details = detailsOf(row);
  return (
    <li className="flex gap-3 border-t border-warm-border px-3 py-2.5 first:border-t-0">
      {actionable && (
        <input
          type="checkbox"
          className="mt-1 size-4 shrink-0 accent-[var(--color-primary)]"
          aria-label={`Create ${row.vehicleNumber}`}
          checked={ticked}
          disabled={!tickable || busy}
          onChange={onToggle}
        />
      )}
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold text-ink">{row.vehicleNumber}</span>
          <PhaseBadge row={row} state={state} />
          {row.earlyJob && <StatusBadge tone="info" size="sm">Early Job {fmtMoney(EARLY_JOB_AMOUNT)}</StatusBadge>}
        </div>
        <p className="mt-0.5 text-xs text-neutral-600">{facts.join(' · ')}</p>
        {details && <p className="mt-0.5 break-words text-xs text-neutral-500">{details}</p>}
        <Reasons row={row} state={state} />
      </div>
      {actionable && (
        <Button variant="ghost" size="compact" onClick={onEdit} disabled={busy} aria-label={`Edit ${row.vehicleNumber}`}>
          Edit
        </Button>
      )}
    </li>
  );
}
