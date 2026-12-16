'use client';

import { fmtMoney } from '@/lib/format/number';
import { useId } from 'react';
import Button from '@/components/ui/Button';
import type { EarlyJobAction, EarlyJobState } from '@/lib/claims/earlyStart';
import type { EarlyJobItem } from '../../_lib/earlyJobs';
import { earlyResultTone } from '../../_lib/plannerDisplay';

/** Words carry the state; the pill tone backs them up. */
const LABEL: Record<EarlyJobState, (amount: number) => string> = {
  SCHEDULED: () => 'Scheduled',
  ON_TIME: () => 'On time',
  LATE: (a) => `Late — ${fmtMoney(a)} held`,
  RESTORED: () => 'Restored',
  UNTAGGED: () => 'Untagged',
};

export function EarlyJobStateChip({ item, amount }: { item: EarlyJobItem; amount: number }) {
  const by = item.state !== 'SCHEDULED' ? item.decidedBy : null;
  return (
    <span className="cc-pill max-w-[16rem]" data-tone={earlyResultTone(item.state)} title={item.note ?? undefined}>
      <span className="shrink-0">{LABEL[item.state](amount)}</span>
      {by && <span className="min-w-0 truncate" title={by}>&nbsp;· {by}</span>}
    </span>
  );
}

/** "Job cancelled — Traffic decides": the job closed after its $25 was filed; nothing is taken back on its own. */
export function EarlyJobClosedChip({ item }: { item: EarlyJobItem }) {
  if (!item.jobClosed) return null;
  const what = item.jobStatus === 'FAILED' ? 'failed' : 'cancelled';
  return <span className="cc-pill" data-tone="danger">Job {what} — Traffic decides</span>;
}

/** Closed job: Traffic takes the $25 back (an UNTAG with a reason) or leaves it. */
function TakeBack({ amount, plate, busy, onAction }: { amount: number; plate: string; busy: boolean; onAction: (a: EarlyJobAction) => void }) {
  return (
    <>
      <span className="text-xs text-neutral-500">Leave as is to keep the {fmtMoney(amount)}</span>
      <Button size="sm" variant="command" loading={busy} onClick={() => onAction('UNTAG')} aria-label={`Take back Early Job ${fmtMoney(amount)} for ${plate}`}>
        Take back {fmtMoney(amount)}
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
      {blocked && <span id={reasonId} className="text-xs text-neutral-500">{blocked}</span>}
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

/** The Traffic controls that fit the state: Restore + Untag, Untag, Re-tag, or Take back (closed job). */
export function EarlyJobControls({ item, amount, canDecide, busy, onAction }: EarlyJobActionsProps) {
  if (!canDecide) return null;
  const plate = item.vehicleNumber ?? item.jobRef ?? 'job';
  return (
    <div className="flex flex-wrap items-center justify-end gap-2">
      {item.jobClosed && <TakeBack amount={amount} plate={plate} busy={busy} onAction={onAction} />}
      {!item.jobClosed && item.state === 'LATE' && (
        <Button size="sm" variant="primary" loading={busy} onClick={() => onAction('RESTORE')} aria-label={`Restore Early Job ${fmtMoney(amount)} for ${plate}`}>
          Restore {fmtMoney(amount)}
        </Button>
      )}
      {!item.jobClosed && item.state !== 'UNTAGGED' && (
        <Button size="sm" variant="ghost" disabled={busy} onClick={() => onAction('UNTAG')} aria-label={`Untag Early Job ${plate}`}>
          Untag
        </Button>
      )}
      {!item.jobClosed && item.state === 'UNTAGGED' && <RetagButton item={item} plate={plate} busy={busy} onAction={onAction} />}
    </div>
  );
}

/** State chip plus the Traffic controls (the job panel's compact Early Job row). */
export default function EarlyJobActions(props: EarlyJobActionsProps) {
  return (
    <div className="flex flex-wrap items-center justify-end gap-2">
      <EarlyJobStateChip item={props.item} amount={props.amount} />
      <EarlyJobClosedChip item={props.item} />
      <EarlyJobControls {...props} />
    </div>
  );
}
