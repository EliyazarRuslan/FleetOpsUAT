'use client';

import { useId } from 'react';
import Button from '@/components/ui/Button';
import type { EarlyJobAction, EarlyJobState } from '@/lib/claims/earlyStart';
import type { EarlyJobItem } from '../../_lib/earlyJobs';

const PILL = 'rounded-full px-2 py-0.5 text-2xs font-semibold';
const NEUTRAL = `${PILL} border border-[var(--color-warm-border)] bg-[var(--status-neutral-bg)] text-[var(--status-neutral-fg)]`;

/** Colour plus words — the label alone carries the state. */
const CHIP: Record<EarlyJobState, { label: (amount: number) => string; className: string }> = {
  SCHEDULED: { label: () => 'Scheduled', className: NEUTRAL },
  ON_TIME: { label: () => 'On time', className: `chip-success ${PILL}` },
  LATE: { label: (a) => `Late — $${a} held`, className: `chip-warning ${PILL}` },
  RESTORED: { label: () => 'Restored', className: `chip-success ${PILL}` },
  UNTAGGED: { label: () => 'Untagged', className: NEUTRAL },
};

export function EarlyJobStateChip({ item, amount }: { item: EarlyJobItem; amount: number }) {
  const chip = CHIP[item.state];
  const by = item.state !== 'SCHEDULED' ? item.decidedBy : null;
  return (
    <span className={`${chip.className} inline-flex max-w-[16rem] items-center`} title={item.note ?? undefined}>
      <span className="shrink-0">{chip.label(amount)}</span>
      {by && <span className="min-w-0 truncate" title={by}>&nbsp;· {by}</span>}
    </span>
  );
}

/** "Job cancelled — Traffic decides": the job closed after its $25 was filed; nothing is taken back on its own. */
export function EarlyJobClosedChip({ item }: { item: EarlyJobItem }) {
  if (!item.jobClosed) return null;
  const what = item.jobStatus === 'FAILED' ? 'failed' : 'cancelled';
  return <span className={`chip-danger ${PILL}`}>Job {what} — Traffic decides</span>;
}

/** Closed job: Traffic takes the $25 back (an UNTAG with a reason) or leaves it. */
function TakeBack({ amount, plate, busy, onAction }: { amount: number; plate: string; busy: boolean; onAction: (a: EarlyJobAction) => void }) {
  return (
    <>
      <span className="text-2xs text-neutral-500">Leave as is to keep the ${amount}</span>
      <Button size="sm" variant="command" loading={busy} onClick={() => onAction('UNTAG')} aria-label={`Take back Early Job $${amount} for ${plate}`}>
        Take back ${amount}
      </Button>
    </>
  );
}

interface EarlyJobActionsProps {
  item: EarlyJobItem;
  amount: number;
  /** Holds detailing::authorize-early-start (Traffic) — otherwise the state reads only. */
  canDecide: boolean;
  busy: boolean;
  onAction: (action: EarlyJobAction) => void;
}

function RetagButton({ item, plate, busy, onAction }: { item: EarlyJobItem; plate: string; busy: boolean; onAction: (a: EarlyJobAction) => void }) {
  const blocked = item.retagBlockedReason;
  const reasonId = useId();
  return (
    <>
      {blocked && <span id={reasonId} className="text-2xs text-neutral-500">{blocked}</span>}
      <Button
        size="sm"
        variant="command"
        loading={busy}
        disabled={Boolean(blocked)}
        title={blocked ?? undefined}
        aria-describedby={blocked ? reasonId : undefined}
        onClick={() => onAction('RETAG')}
        aria-label={`Re-tag Early Job ${plate}`}
      >
        Re-tag
      </Button>
    </>
  );
}

/** State chip plus the Traffic controls that fit it: Restore + Untag, Untag, Re-tag, or Take back (closed job). */
export default function EarlyJobActions({ item, amount, canDecide, busy, onAction }: EarlyJobActionsProps) {
  const plate = item.vehicleNumber ?? item.jobRef ?? 'job';
  return (
    <div className="flex flex-wrap items-center justify-end gap-2">
      <EarlyJobStateChip item={item} amount={amount} />
      <EarlyJobClosedChip item={item} />
      {canDecide && item.jobClosed && <TakeBack amount={amount} plate={plate} busy={busy} onAction={onAction} />}
      {canDecide && !item.jobClosed && item.state === 'LATE' && (
        <Button size="sm" variant="primary" loading={busy} onClick={() => onAction('RESTORE')} aria-label={`Restore Early Job $${amount} for ${plate}`}>
          Restore ${amount}
        </Button>
      )}
      {canDecide && !item.jobClosed && item.state !== 'UNTAGGED' && (
        <Button size="sm" variant="ghost" disabled={busy} onClick={() => onAction('UNTAG')} aria-label={`Untag Early Job ${plate}`}>
          Untag
        </Button>
      )}
      {canDecide && !item.jobClosed && item.state === 'UNTAGGED' && <RetagButton item={item} plate={plate} busy={busy} onAction={onAction} />}
    </div>
  );
}
