import type { FormEvent, ReactNode } from 'react';

export interface SubmitFooterProps {
  /** Early Job Depart bar — sits above Start while the visit is not started. */
  departBar?: ReactNode;
  submitError: string;
  offlineFlash: boolean;
  isCompleted: boolean;
  reopenStatus: string | null;
  reopening: boolean;
  saving: boolean;
  submitting: boolean;
  savedFlash: boolean;
  onReopen: () => void;
  onSave: () => void;
  onSubmit: (e: FormEvent) => void;
  /** "Completed Job" — marks only THIS CCR's workshop scope done (job stays
   *  open for other CCRs). Hidden when no scope is assigned to the user. */
  showScopeCompleted: boolean;
  scopeCompleting: boolean;
  scopeCompleted: boolean;
  onScopeCompleted: () => void;
  /** This CCR finished every visit assigned to them while the job stays open
   *  for the other CCRs — the form is read-only, but Reopen is not offered
   *  (that path needs a whole-job COMPLETED; the CCE reopens from the web). */
  scopeLocked: boolean;
  /** CCE flagged Ready To Return — the footer switches to the collect-back set
   *  (Collected · Complete Job · Return, then Submit Job) and drops Save: the
   *  job is past working state. */
  isReadyReturn: boolean;
  /** ANY workshop pair still open — Submit Job stays locked until the CCE
   *  flags Ready To Return. Recovery visits ignore this (see
   *  submitLockedByOutstandingPairs) so the holding SRT can file the report. */
  anyPairOutstanding: boolean;
  /** Job not started yet — footer shows Start Job instead of Submit/Completed
   *  (fields are locked until Start is pressed). */
  notStarted: boolean;
  starting: boolean;
  onStart: () => void;
  /** When set, Start Job is disabled with this reason (e.g. the CCE hasn't
   *  decided Replacement Yes/No yet). */
  startBlockedReason?: string | null;
  /** Auto-start is suppressed for this caller (No. 1 SRT reviewing a recovery
   *  job) — show the manual Start Job button instead of the "Starting…"
   *  in-flight state that assumes the page is starting itself. */
  manualStart?: boolean;
  /** Collected — the CCR physically collected the vehicle for this visit.
   *  Hidden for legacy jobs without workshop pairs. */
  showCollected: boolean;
  collecting: boolean;
  collected: boolean;
  onCollected: () => void;
  /** Return — the CCR handed the vehicle back. Only offered on the
   *  Ready-To-Return leg, and only after Collected (the server enforces the
   *  same order). Hidden for legacy jobs without workshop pairs. */
  showReturn: boolean;
  returning: boolean;
  returned: boolean;
  onReturn: () => void;
  /** Open Rental delivery leg — Delivered is the ONLY action (photos
   *  mandatory; the press completes the visit). Also true for the combined
   *  Open-Close leg, which uses the same action set. */
  openRental: boolean;
  /** Combined Open-Close Rental leg — the one press delivers the open-rental
   *  vehicle AND collects the close-rental one back, so it is labelled for both. */
  openClose: boolean;
  /** Close Rental collection leg — Collected is the ONLY action (the press
   *  completes the visit). */
  closeRental: boolean;
  /** Delivered — the CCR handed the vehicle to the customer. Hidden for
   *  legacy jobs without workshop pairs. */
  showDelivered: boolean;
  delivering: boolean;
  delivered: boolean;
  onDelivered: () => void;
  /** Failed Job — Open Rental escape hatch: the handover could not happen
   *  (no-show, rejection at the door). Confirmed inline with an optional
   *  reason; marks the visit FAILED and releases the CCR from the job. */
  failing: boolean;
  onFailed: (reason: string) => void;
}

/** Props handed to every per-mode footer body — the footer props plus the
 *  combined in-flight flag (any action busy disables the rest). */
export type FooterBodyProps = SubmitFooterProps & { busy: boolean };
