'use client';

import { useState } from 'react';
import Button from '@/components/ui/Button';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import StatusBadge from '@/components/ui/StatusBadge';
import { SELF_VERIFY_MESSAGE, type ActionOp } from '@/lib/preopen/actionSchemas';
import { WAIVE_REASON_MIN } from '@/lib/preopen/types';
import { fmtSgDateTime } from '@/lib/sgTime';
import type { ActionOpArgs, PreopenCheckDetail } from '../_lib/api';
import { ACTION_STATUS_LABEL, ACTION_STATUS_TONE, SOURCE_LABEL } from '../_lib/format';

type PreopenActionRow = PreopenCheckDetail['actions'][number];

/** What the caller may do on this check right now (permission × check status). */
export interface RowCan {
  /** preopen:manage-actions on a non-terminal check: start, done, re-open. */
  manage: boolean;
  /** preopen:waive-action on a non-terminal check. */
  waive: boolean;
  /** preopen:qc-sign while the check is READY_FOR_QC: verify, send back. */
  review: boolean;
  /** preopen:workshop on a non-terminal check: pick actions for the workshop card. */
  pick: boolean;
}

export type RunOp = (args: ActionOpArgs, after: () => void) => void;

interface ActionRowProps {
  action: PreopenActionRow;
  can: RowCan;
  myUserId: number | null;
  picked: boolean;
  onPick: (id: string) => void;
  run: RunOp;
  /** The op in flight on this check (any row), or null. */
  pending: ActionOpArgs | null;
  /** Some row on the check has a workshop checkbox: rows without one keep its width so labels align. */
  pickColumn: boolean;
}

type Ask = 'done' | 'waive' | 'qc-reopen';

const ASK: Readonly<Record<Ask, { title: string; confirm: string; reason: string; minLength?: number; variant: 'info' | 'warning' }>> = {
  done: { title: 'Mark done', confirm: 'Mark done', reason: 'What was done', variant: 'info' },
  waive: { title: 'Waive this action', confirm: 'Waive action', reason: 'Why it can be left as is', minLength: WAIVE_REASON_MIN, variant: 'warning' },
  'qc-reopen': { title: 'Send back to prep', confirm: 'Send back', reason: 'What needs redoing', variant: 'warning' },
};

const OPEN_WORK = (a: PreopenActionRow): boolean => a.status === 'OPEN' || a.status === 'IN_PROGRESS';
/** May the caller pick this action for the workshop card (open work, not yet at a workshop)? */
export const isPickable = (a: PreopenActionRow, can: Pick<RowCan, 'pick'>): boolean =>
  can.pick && OPEN_WORK(a) && a.workshopJobId === null;
const CLOSED_UNVERIFIED = (a: PreopenActionRow): boolean => !OPEN_WORK(a) && a.verifiedAt === null;
const byLine = (...parts: Array<string | null>): string => parts.filter(Boolean).join(' · ');
const at = (iso: string | null): string | null => (iso ? fmtSgDateTime(iso) : null);

/** Notes on the row: QC send-back note, done / waive note with the doer, verifier. */
function ActionNotes({ action: a }: { action: PreopenActionRow }) {
  const lines = [
    a.assigneeNote ? `QC note: ${a.assigneeNote}` : null,
    a.doneNote ? byLine(`Done: ${a.doneNote}`, a.doneByName, at(a.doneAt)) : null,
    a.waiveReason ? byLine(`Waived: ${a.waiveReason}`, a.doneByName, at(a.doneAt)) : null,
    a.verifiedAt ? byLine(`Verified by ${a.verifiedByName ?? 'unknown'}`, at(a.verifiedAt)) : null,
  ].filter((l): l is string => l !== null);
  if (lines.length === 0) return null;
  return (
    <span className="flex flex-col gap-0.5 text-xs text-neutral-600">
      {lines.map((l) => <span key={l}>{l}</span>)}
    </span>
  );
}

function ActionMeta({ action: a }: { action: PreopenActionRow }) {
  const marks = a.source === 'DERIVED' && a.category === 'BODYWORK' && a.markIds.length > 0 ? a.markIds.length : 0;
  return (
    <span className="flex flex-wrap items-center gap-1.5 text-xs text-neutral-500">
      <span>{SOURCE_LABEL[a.source]}</span>
      {marks > 0 && (
        <span className="rounded-full border border-[var(--color-warm-border)] bg-[var(--color-muted-bg)] px-2 py-0.5 text-ink">
          {marks === 1 ? '1 mark' : `${marks} marks`}
        </span>
      )}
      {a.workshopJobId && <span>{`Workshop job ${a.workshopJobId}`}</span>}
    </span>
  );
}

interface ButtonsProps extends Omit<ActionRowProps, 'picked' | 'onPick' | 'pickColumn'> {
  onAsk: (ask: Ask) => void;
}

type OpButtonsProps = Omit<ButtonsProps, 'myUserId'> & { busy: boolean; loading: (op: ActionOp) => boolean };

const noop = () => undefined;

/** Prep ops (manage / waive): start, done, waive, re-open. */
function PrepButtons({ action: a, can, run, busy, loading, onAsk }: OpButtonsProps) {
  const open = OPEN_WORK(a);
  return (
    <>
      {can.manage && a.status === 'OPEN' && (
        <Button variant="command" size="compact" disabled={busy} loading={loading('start')} onClick={() => run({ actionId: a.id, op: 'start' }, noop)}>Start</Button>
      )}
      {can.manage && open && <Button variant="command" size="compact" disabled={busy} onClick={() => onAsk('done')}>Done</Button>}
      {can.waive && open && <Button variant="ghost" size="compact" disabled={busy} onClick={() => onAsk('waive')}>Waive</Button>}
      {can.manage && CLOSED_UNVERIFIED(a) && (
        <Button variant="ghost" size="compact" disabled={busy} loading={loading('reopen-own')} onClick={() => run({ actionId: a.id, op: 'reopen-own' }, noop)}>Re-open</Button>
      )}
    </>
  );
}

/** QC review (verify / send back). Verify is off on the caller's own work (owner decision Q5). */
function ReviewButtons({ action: a, run, busy, loading, onAsk, ownWork }: OpButtonsProps & { ownWork: boolean }) {
  return (
    <>
      <Button
        variant="primary"
        size="compact"
        disabled={busy || ownWork}
        title={ownWork ? SELF_VERIFY_MESSAGE : undefined}
        loading={loading('verify')}
        onClick={() => run({ actionId: a.id, op: 'verify' }, noop)}
      >
        Verify
      </Button>
      <Button variant="ghost" size="compact" disabled={busy} onClick={() => onAsk('qc-reopen')}>Send back</Button>
    </>
  );
}

/** The row's buttons: prep ops (manage / waive) and the QC review (verify / send back). */
function ActionButtons({ myUserId, ...props }: ButtonsProps) {
  const { action: a, can, pending } = props;
  const loading = (op: ActionOp) => pending?.actionId === a.id && pending.op === op;
  const ops = { ...props, busy: pending !== null, loading };
  const ownWork = myUserId !== null && a.doneBy === myUserId;
  const review = can.review && CLOSED_UNVERIFIED(a);
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex flex-wrap gap-2">
        <PrepButtons {...ops} />
        {review && <ReviewButtons {...ops} ownWork={ownWork} />}
      </div>
      {review && ownWork && <p className="text-xs text-[var(--status-warning-fg)]">{SELF_VERIFY_MESSAGE}</p>}
    </div>
  );
}

/** One prep action: label, source, status, notes and the ops the caller may run. */
export default function ActionRow(props: ActionRowProps) {
  const { action: a, can, myUserId, picked, onPick, run, pending, pickColumn } = props;
  const [ask, setAsk] = useState<Ask | null>(null);
  const spec = ask ? ASK[ask] : null;
  const pickable = isPickable(a, can);

  return (
    <li className="flex flex-col gap-2 border-t border-[var(--color-warm-border)] py-3 first:border-t-0">
      <div className="flex items-start gap-3">
        {pickable && (
          <input
            type="checkbox"
            checked={picked}
            onChange={() => onPick(a.id)}
            aria-label={`Pick ${a.label} for the workshop`}
            className="mt-0.5 size-4 shrink-0 accent-[var(--color-primary)]"
          />
        )}
        {!pickable && pickColumn && <span data-testid="pick-spacer" aria-hidden="true" className="mt-0.5 size-4 shrink-0" />}
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="text-sm font-medium text-ink">{a.label}</span>
          <ActionMeta action={a} />
          <ActionNotes action={a} />
        </span>
        <StatusBadge tone={ACTION_STATUS_TONE[a.status]} size="sm">{ACTION_STATUS_LABEL[a.status]}</StatusBadge>
      </div>
      <ActionButtons action={a} can={can} myUserId={myUserId} run={run} pending={pending} onAsk={setAsk} />
      <ConfirmDialog
        open={spec !== null}
        onClose={() => setAsk(null)}
        title={spec?.title ?? ''}
        description={a.label}
        confirmLabel={spec?.confirm}
        variant={spec?.variant}
        loading={pending?.actionId === a.id && pending.op === ask}
        reason={spec ? { label: spec.reason, minLength: spec.minLength } : undefined}
        onConfirm={({ reason }) => ask && run({ actionId: a.id, op: ask, note: reason }, () => setAsk(null))}
      />
    </li>
  );
}
