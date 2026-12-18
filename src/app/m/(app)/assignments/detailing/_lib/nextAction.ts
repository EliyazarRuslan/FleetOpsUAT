import { ACTION_EFFECT } from '@/lib/mobile/statusLanguage';
import type { GateAction, GateResult } from '@/lib/jobMarking/signGates';
import { resolveFooterMode, type FooterMode, type FooterModeInput } from './submitFooterMode';

/**
 * The detailing/recovery visit's next valid action — which ONE action the
 * sticky bar promotes, which others stay reachable, and why the primary is
 * disabled. Pure: every input is state the page already holds; the mode
 * itself still comes from `resolveFooterMode`, so the action SETS per state
 * are unchanged — only their emphasis is.
 */

export type VisitActionKind =
  | 'reopen'
  | 'depart'
  | 'start'
  | 'collected'
  | 'delivered'
  | 'return'
  | 'scope-completed'
  | 'submit';

/** Early Job Depart (uat `useEarlyJobDepart`) — absent off the Depart lane. */
export interface DepartInput {
  /** Depart can still be tapped: a Depart view, no Depart on this visit yet. */
  available: boolean;
  /** Start waits for Depart: an undeparted scheduled Early Job (no auto-Start). */
  leads: boolean;
  /** Past the Depart opening time on the SGT clock (the server re-checks). */
  open: boolean;
  /** Opening time, e.g. "07:00". */
  opensAt: string;
}

export interface NextActionInput extends FooterModeInput {
  /** Early Job Depart state; null / absent = no Depart on this visit. */
  depart?: DepartInput | null;
  /** Submit Job locked by other open pairs (already through submitLockedByOutstandingPairs). */
  submitLocked: boolean;
  showCollected: boolean;
  collected: boolean;
  showDelivered: boolean;
  delivered: boolean;
  showReturn: boolean;
  returned: boolean;
  showScopeCompleted: boolean;
  scopeCompleted: boolean;
  /** Open-Close Rental leg — Delivered also collects the close-rental vehicle. */
  openClose: boolean;
  /** Start opens the dashboard-reading sheet first. */
  readingRequired: boolean;
  /** Submit parks the job at Workshop (Recovery Form "Sent to workshop"). */
  submitToWorkshop: boolean;
  /**
   * Voucher sign gates per press (useSignGates) — set only while job marking
   * and vehicle condition are on and the job has a voucher; absent = no gating.
   */
  signGates?: Partial<Record<GateAction, GateResult>>;
  /** The rental agreement awaits the customer's signature on this CCR's handover visit (card + phone view). */
  agreementToSign?: boolean;
  /** A sign or can't-sign for it is queued on this phone — Delivered sends it first. */
  agreementPending?: 'sign' | 'unable' | null;
}

export interface PrimaryPlan {
  kind: VisitActionKind;
  label: string;
  /** Already pressed on this visit — shown with ✓ and disabled. */
  done: boolean;
  disabledReason: string | null;
  effect: string | null;
  /** The page is starting the visit by itself (in-flight state, no tap). */
  autoStarting?: boolean;
  /** Blocked by a sign gate: the first unsigned voucher stage (sectionKey) — the footer links to it. */
  openVoucherStage?: string;
  /** Blocked until the customer signs the rental agreement — the footer links to the sign screen. */
  openAgreement?: true;
}

export interface OtherAction {
  kind: VisitActionKind;
  /** Already pressed on this visit — shown with ✓, disabled. */
  done: boolean;
  /** Return before Collected / Depart before it opens — shown disabled. */
  blocked: boolean;
  /** Why a blocked action is disabled, shown inline (null = self-evident). */
  reason?: string | null;
  /** Blocked until the customer signs the rental agreement. */
  openAgreement?: true;
}

export interface NextActionPlan {
  mode: FooterMode;
  primary: PrimaryPlan | null;
  /** Other actions offered in this state, in display order (never the primary). */
  others: readonly OtherAction[];
  /** Save is offered as the secondary action (same states as before). */
  save: boolean;
  /** Failed Job escape hatch (Open Rental, before Delivered). */
  failed: boolean;
  /** Read-only states: the sentence shown instead of an action. */
  notice: string | null;
  /** Sign gates on: a soft line when signatures could not be checked (never blocks); absent with gates off. */
  signNotice?: string | null;
  /** A late agreement or queued signature can still be opened after delivery. */
  showDeliveredAgreement?: boolean;
}

export const SUBMIT_LOCKED_REASON =
  'Other visits on this job are still open — Submit Job unlocks when the CCE flags Ready To Return.';
export const RETURN_NEEDS_COLLECTED_REASON = 'Mark the vehicle Collected first.';
export const REOPEN_PENDING_NOTICE = 'Reopen requested — waiting for the CCE to approve.';
export const JOB_COMPLETED_NOTICE = 'Job completed — this form is read-only.';
/** Start waits while a live Depart is being saved (uat: never overtakes it). */
export const START_WAITS_FOR_DEPART_REASON = 'Saving Depart…';
export const departOpensReason = (opensAt: string): string => `Depart opens at ${opensAt}.`;
export const SIGN_UNKNOWN_NOTICE = "Couldn't check signatures — check the voucher before you go";
export const AGREEMENT_SIGN_REASON = 'Customer must sign the rental agreement.';
export const SCOPE_LOCKED_NOTICE =
  'Your visit is done — this form is read-only. The job stays open for the other assigned staff.';

/** Idle label per action (busy / done labels are the renderer's). */
export function actionLabel(kind: VisitActionKind, i: Pick<NextActionInput, 'openClose' | 'openRental'>): string {
  switch (kind) {
    case 'reopen':
      return 'Reopen Job';
    case 'depart':
      return 'Depart';
    case 'start':
      return 'Start Job';
    case 'collected':
      return 'Collected';
    case 'delivered':
      return i.openClose ? 'Delivered/Collected' : 'Delivered';
    case 'return':
      return 'Return';
    case 'scope-completed':
      // On the Open Rental leg this press is the visit's Submit Job.
      return i.openRental ? 'Submit Job' : 'Completed Job';
    case 'submit':
      return 'Submit Job';
  }
}

function isDone(kind: VisitActionKind, i: NextActionInput): boolean {
  switch (kind) {
    case 'collected':
      return i.collected;
    case 'delivered':
      return i.delivered;
    case 'return':
      return i.returned;
    case 'scope-completed':
      return i.scopeCompleted;
    default:
      return false;
  }
}

function effectFor(kind: VisitActionKind, i: NextActionInput): string | null {
  switch (kind) {
    case 'reopen':
      return ACTION_EFFECT.reopen;
    case 'depart':
      return ACTION_EFFECT.depart;
    case 'start':
      return i.readingRequired ? ACTION_EFFECT['start-with-reading'] : ACTION_EFFECT.start;
    case 'collected':
      return i.closeRental ? ACTION_EFFECT['close-rental-collected'] : ACTION_EFFECT.collected;
    case 'delivered':
      return i.openClose ? ACTION_EFFECT['delivered-collected'] : ACTION_EFFECT.delivered;
    case 'return':
      return ACTION_EFFECT.return;
    case 'scope-completed':
      return ACTION_EFFECT['visit-done'];
    case 'submit':
      return i.submitToWorkshop ? ACTION_EFFECT['submit-to-workshop'] : ACTION_EFFECT['submit-report'];
  }
}

function plan(kind: VisitActionKind, i: NextActionInput, disabledReason: string | null = null): PrimaryPlan {
  const done = isDone(kind, i);
  return {
    kind,
    label: actionLabel(kind, i),
    done,
    disabledReason: done ? null : disabledReason,
    effect: done ? null : effectFor(kind, i),
  };
}

const NO_ACTION = { others: [], save: false, failed: false } as const;

function othersOf(kinds: readonly VisitActionKind[], primary: VisitActionKind, i: NextActionInput): OtherAction[] {
  return kinds
    .filter((k) => k !== primary)
    .map((kind) => ({ kind, done: isDone(kind, i), blocked: kind === 'return' && !i.collected }));
}

/** Ready To Return: Collected → Return → Submit Job (Submit stays reachable throughout). */
function readyReturnPlan(i: NextActionInput): NextActionPlan {
  const kind: VisitActionKind =
    i.showCollected && !i.collected ? 'collected' : i.showReturn && !i.returned ? 'return' : 'submit';
  const reason = kind === 'return' && !i.collected ? RETURN_NEEDS_COLLECTED_REASON : null;
  const offered: VisitActionKind[] = [
    ...(i.showCollected ? (['collected'] as const) : []),
    ...(i.showScopeCompleted ? (['scope-completed'] as const) : []),
    ...(i.showReturn ? (['return'] as const) : []),
    'submit',
  ];
  return {
    mode: 'ready-return',
    primary: plan(kind, i, reason),
    others: othersOf(offered, kind, i),
    save: true,
    failed: false,
    notice: null,
  };
}

/** Working: Submit when it is open; otherwise Collected → Completed Job → (locked) Submit. */
function workingPlan(i: NextActionInput): NextActionPlan {
  const chips: VisitActionKind[] = [
    ...(i.showDelivered ? (['delivered'] as const) : []),
    ...(i.showCollected ? (['collected'] as const) : []),
    ...(i.showScopeCompleted ? (['scope-completed'] as const) : []),
  ];
  let primary: PrimaryPlan;
  if (!i.submitLocked) primary = plan('submit', i);
  else if (i.showCollected && !i.collected) primary = plan('collected', i);
  else if (i.showScopeCompleted && !i.scopeCompleted) primary = plan('scope-completed', i);
  else primary = plan('submit', i, SUBMIT_LOCKED_REASON);
  return {
    mode: 'working',
    primary,
    others: othersOf(chips, primary.kind, i),
    save: true,
    failed: false,
    notice: null,
  };
}

/** Depart as a chip beside the primary (optional Depart, no money effect). */
function departChip(d: DepartInput | null | undefined): OtherAction[] {
  if (!d?.available) return [];
  return [{ kind: 'depart', done: false, blocked: !d.open, reason: d.open ? null : departOpensReason(d.opensAt) }];
}

/** Auto-start in flight; an optional Depart stays reachable. */
function autoStartingPlan(i: NextActionInput): NextActionPlan {
  return {
    mode: 'auto-starting',
    primary: { ...plan('start', i), autoStarting: true },
    others: departChip(i.depart),
    save: false,
    failed: false,
    notice: null,
  };
}

/**
 * Not started. An undeparted scheduled Early Job leads with Depart (the
 * form never auto-Starts it); Start stays reachable as a chip — Start
 * without Depart is allowed, the server holds the $25 for Traffic. Any
 * other Depart is optional: Start leads, Depart is a chip.
 */
function notStartedPlan(i: NextActionInput): NextActionPlan {
  const d = i.depart;
  const startReason = i.startBlockedReason ?? null;
  const base = { mode: 'not-started' as const, save: true, failed: false, notice: null };
  if (d?.available && d.leads) {
    return {
      ...base,
      primary: plan('depart', i, d.open ? null : departOpensReason(d.opensAt)),
      others: [{ kind: 'start', done: false, blocked: Boolean(startReason), reason: startReason }],
    };
  }
  return { ...base, primary: plan('start', i, startReason), others: departChip(d) };
}

/**
 * The sign gate a press answers to; null = not gated. On the Open Rental leg
 * the scope-completed press is the visit's Submit Job; elsewhere Completed Job is not gated.
 */
export function gateActionOf(kind: VisitActionKind, openRental: boolean): GateAction | null {
  switch (kind) {
    case 'collected':
    case 'delivered':
    case 'return':
    case 'submit':
      return kind;
    case 'scope-completed':
      return openRental ? 'submit' : null;
    default:
      return null;
  }
}

function gateOf(kind: VisitActionKind, i: NextActionInput): GateResult | null {
  const action = gateActionOf(kind, i.openRental);
  return action ? (i.signGates?.[action] ?? null) : null;
}

/** An existing disabled reason (or done / auto-start) wins over the sign gate. */
function gatedPrimary(p: PrimaryPlan, i: NextActionInput): PrimaryPlan {
  if (p.done || p.disabledReason || p.autoStarting) return p;
  const gate = gateOf(p.kind, i);
  if (!gate?.reason) return p;
  return { ...p, disabledReason: gate.reason, openVoucherStage: gate.missing[0]?.sectionKey };
}

/** An action already blocked keeps its own block (e.g. Return before Collected). */
function gatedOther(o: OtherAction, i: NextActionInput): OtherAction {
  if (o.done || o.blocked) return o;
  const gate = gateOf(o.kind, i);
  return gate?.reason ? { ...o, blocked: true, reason: gate.reason } : o;
}

/** The soft notice: an action still on offer whose stages could not be checked. */
function signNoticeOf(plan: NextActionPlan, i: NextActionInput): string | null {
  const offered = [...(plan.primary ? [plan.primary] : []), ...plan.others].filter((a) => !a.done);
  return offered.some((a) => gateOf(a.kind, i)?.unknown) ? SIGN_UNKNOWN_NOTICE : null;
}

function withSignGates(plan: NextActionPlan, i: NextActionInput): NextActionPlan {
  if (!i.signGates) return plan;
  return {
    ...plan,
    primary: plan.primary && gatedPrimary(plan.primary, i),
    others: plan.others.map((o) => gatedOther(o, i)),
    signNotice: signNoticeOf(plan, i),
  };
}

/** Delivered waits for the agreement — unless a sign / can't-sign is already queued (the press sends it first). */
function agreementBlocks(i: NextActionInput): boolean {
  // Only the handover legs (as the server's deliveredGate): another visit of the same job is not held.
  return (i.openRental || i.openClose) && i.agreementToSign === true && !i.agreementPending;
}

/** D5/D13: Delivered (Open Rental and Open-Close legs) is locked until the agreement is signed. Wins over voucher gates. */
function withAgreementGate(plan: NextActionPlan, i: NextActionInput): NextActionPlan {
  if (i.delivered && !i.isCompleted && !i.scopeCompleted && !i.scopeLocked && (i.agreementToSign || i.agreementPending)) {
    return { ...plan, showDeliveredAgreement: true };
  }
  if (!agreementBlocks(i)) return plan;
  const p = plan.primary;
  const primary = p && p.kind === 'delivered' && !p.done && !p.disabledReason
    ? { ...p, disabledReason: AGREEMENT_SIGN_REASON, openAgreement: true as const }
    : p;
  const others = plan.others.map((o) =>
    o.kind === 'delivered' && !o.done && !o.blocked
      ? { ...o, blocked: true, reason: AGREEMENT_SIGN_REASON, openAgreement: true as const }
      : o);
  return { ...plan, primary, others };
}

export function deriveNextAction(i: NextActionInput): NextActionPlan {
  return withSignGates(withAgreementGate(planForMode(i), i), i);
}

function planForMode(i: NextActionInput): NextActionPlan {
  const mode = resolveFooterMode(i);
  switch (mode) {
    case 'completed-pending':
      return { mode, primary: null, ...NO_ACTION, notice: REOPEN_PENDING_NOTICE };
    case 'completed-reopen':
      return { mode, primary: plan('reopen', i), ...NO_ACTION, notice: JOB_COMPLETED_NOTICE };
    case 'scope-locked':
      return { mode, primary: null, ...NO_ACTION, notice: SCOPE_LOCKED_NOTICE };
    case 'auto-starting':
      return autoStartingPlan(i);
    case 'not-started':
      return notStartedPlan(i);
    case 'ready-return':
      return readyReturnPlan(i);
    case 'open-rental':
      return {
        mode,
        primary: plan(i.delivered ? 'scope-completed' : 'delivered', i),
        others: [],
        save: true,
        failed: !i.delivered,
        notice: null,
      };
    case 'close-rental':
      return { mode, primary: plan('collected', i), others: [], save: true, failed: false, notice: null };
    case 'working':
      return workingPlan(i);
  }
}
