/**
 * Which action set the sticky footer renders. Exactly one applies; the order
 * of the checks in `resolveFooterMode` is the precedence (completed beats
 * everything, then scope-locked, then the Start gate, then the leg type).
 */
export type FooterMode =
  /** Whole job COMPLETED, reopen request awaiting approval — amber banner. */
  | 'completed-pending'
  /** Whole job COMPLETED — Reopen Job button. */
  | 'completed-reopen'
  /** This CCR's visits are all done while the job stays open — read-only notice. */
  | 'scope-locked'
  /** Job auto-starts on open — in-flight "Starting…" state. */
  | 'auto-starting'
  /** Not started, manual Start Job (auto-start failed / blocked / suppressed). */
  | 'not-started'
  /** CCE flagged Ready To Return — collect-back action set. */
  | 'ready-return'
  /** Open Rental (or Open-Close) delivery leg — Delivered / Submit / Failed. */
  | 'open-rental'
  /** Close Rental collection leg — Collected is the only action. */
  | 'close-rental'
  /** Working state — milestone chips above Save + Submit Job. */
  | 'working';

export interface FooterModeInput {
  isCompleted: boolean;
  reopenStatus: string | null;
  scopeLocked: boolean;
  notStarted: boolean;
  submitError: string;
  startBlockedReason?: string | null;
  manualStart?: boolean;
  isReadyReturn: boolean;
  openRental: boolean;
  closeRental: boolean;
}

export function resolveFooterMode(f: FooterModeInput): FooterMode {
  if (f.isCompleted) {
    return f.reopenStatus === 'PENDING' ? 'completed-pending' : 'completed-reopen';
  }
  if (f.scopeLocked) return 'scope-locked';
  // The job starts itself when the page opens; show the in-flight state
  // instead of a Start button. If auto-start fails (submitError), the
  // replacement decision blocks it, or the caller never auto-starts
  // (manualStart — No. 1 SRT), the manual Start branch takes over.
  if (f.notStarted) {
    const autoStarting = !f.submitError && !f.startBlockedReason && !f.manualStart;
    return autoStarting ? 'auto-starting' : 'not-started';
  }
  if (f.isReadyReturn) return 'ready-return';
  if (f.openRental) return 'open-rental';
  if (f.closeRental) return 'close-rental';
  return 'working';
}

/**
 * Detailing multi-CCR: Submit stays locked while any workshop pair is still
 * open — the SRT/CCR finishes via Completed Job, then the CCE flags Ready To
 * Return and Submit unlocks.
 *
 * Recovery visits are different: Submit itself completes the recovery pair /
 * job. Locking on outstanding pairs would leave the holding SRT stuck (Save
 * works, Submit never unlocks) until Ready To Return.
 */
export function submitLockedByOutstandingPairs(
  anyPairOutstanding: boolean,
  isRecoveryVisit: boolean,
): boolean {
  return anyPairOutstanding && !isRecoveryVisit;
}
