/**
 * Pre-open check and action lifecycle rules (spec 2026-11-02 §5–§6). Pure: no I/O,
 * no mutation of inputs. Services call these inside their transactions; the UI uses
 * them to decide which buttons to show.
 */
import type { ActionStatus, CheckStatus } from './types';

type Timestamp = Date | string | null | undefined;

export interface LifecycleAction {
  status: ActionStatus;
  verifiedAt?: Timestamp;
}

export interface ConsumableCheck {
  status: CheckStatus;
  consumedAt?: Timestamp;
  lapsedAt?: Timestamp;
}

export type QcSignState = { ok: true } | { ok: false; reason: string };

/** Allowed action moves. DONE and WAIVED only re-open (QC sends work back). */
export const ACTION_TRANSITIONS: Readonly<Record<ActionStatus, readonly ActionStatus[]>> = {
  OPEN: ['IN_PROGRESS', 'DONE', 'WAIVED'],
  IN_PROGRESS: ['OPEN', 'DONE', 'WAIVED'],
  DONE: ['OPEN'],
  WAIVED: ['OPEN'],
};

/** Statuses after which the check's actions are frozen. QC_FAILED is not terminal. */
export const TERMINAL_CHECK_STATUSES = ['QC_PASSED', 'LAPSED', 'CONSUMED'] as const satisfies readonly CheckStatus[];

const TERMINAL: Readonly<Record<CheckStatus, boolean>> = {
  SUBMITTED: false,
  IN_PREP: false,
  READY_FOR_QC: false,
  QC_FAILED: false,
  QC_PASSED: true,
  LAPSED: true,
  CONSUMED: true,
};

const PENDING_ACTION: Readonly<Record<ActionStatus, boolean>> = {
  OPEN: true,
  IN_PROGRESS: true,
  DONE: false,
  WAIVED: false,
};

export function isTerminalCheckStatus(status: CheckStatus): boolean {
  return TERMINAL[status] === true;
}

export function canMoveAction(from: ActionStatus, to: ActionStatus): boolean {
  return ACTION_TRANSITIONS[from]?.includes(to) ?? false;
}

/** Recompute a check's status after an action write. Terminal statuses never move. */
export function statusAfterActions(current: CheckStatus, actions: readonly Pick<LifecycleAction, 'status'>[]): CheckStatus {
  if (isTerminalCheckStatus(current)) return current;
  return actions.some((a) => PENDING_ACTION[a.status]) ? 'IN_PREP' : 'READY_FOR_QC';
}

/** A check with no derived actions goes straight to the QC queue. */
export function initialStatus(actionCount: number): CheckStatus {
  return actionCount === 0 ? 'READY_FOR_QC' : 'SUBMITTED';
}

export function actionsEditable(status: CheckStatus): boolean {
  return !isTerminalCheckStatus(status);
}

/** Whether a QC Lead may sign the check off as Ready for Delivery. */
export function qcSignState(status: CheckStatus, actions: readonly LifecycleAction[]): QcSignState {
  if (status !== 'READY_FOR_QC') return { ok: false, reason: 'Not ready for QC' };
  const unverified = actions.filter((a) => !PENDING_ACTION[a.status] && a.verifiedAt == null).length;
  if (unverified > 0) return { ok: false, reason: `${unverified} actions not verified` };
  return { ok: true };
}

/** A passed check covers exactly one handover (E1). */
export function isConsumable(check: ConsumableCheck): boolean {
  return check.status === 'QC_PASSED' && check.consumedAt == null && check.lapsedAt == null;
}
