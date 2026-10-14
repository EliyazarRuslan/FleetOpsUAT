/**
 * The one mobile status vocabulary — wording + tone for work, evidence, visit
 * and queue state. Every `/m` screen reads its status words from here so the
 * same situation is always described the same way.
 *
 * Rules this module enforces (and its tests pin):
 *  - Anything still on the phone (queued / offline) is NEVER "Submitted" or
 *    "Completed" — it is "Saved on this phone" until the server has it.
 *  - "Submitted" means the server received it. Approval is a separate state.
 *  - "Paid" only when the backend explicitly says paid (`paid === true`).
 *  - A finished visit is "Your visit is done"; "Job completed" only when the
 *    whole job's status is COMPLETED.
 *
 * Pure — no React, no IndexedDB. Callers pass the queue snapshot they already
 * hold (`useOfflineQueue().items`) and server fields they already fetched.
 */
import type { QueuedItem } from '@/lib/offline/queue';

export type StatusTone = 'neutral' | 'info' | 'success' | 'warning' | 'danger';

export interface StatusWord {
  label: string;
  tone: StatusTone;
  /** One short sentence for screen readers / an expanded explanation. */
  detail: string;
}

// ── Work (reports, saves, claims) ────────────────────────────────────────────

export type WorkState =
  | 'saved-on-phone'
  | 'sending'
  | 'needs-retry'
  | 'submitted'
  | 'approved'
  | 'rejected'
  | 'paid';

export const WORK_STATUS: Readonly<Record<WorkState, StatusWord>> = {
  'saved-on-phone': {
    label: 'Saved on this phone',
    tone: 'warning',
    detail: 'Waiting to send — it has not reached the office yet.',
  },
  sending: { label: 'Sending', tone: 'info', detail: 'Sending to the office now.' },
  'needs-retry': {
    label: 'Needs retry',
    tone: 'danger',
    detail: 'Sending stopped. Open Sync to retry.',
  },
  submitted: {
    label: 'Submitted',
    tone: 'info',
    detail: 'The office received it. Approval is separate.',
  },
  approved: { label: 'Approved', tone: 'success', detail: 'Approved by the office.' },
  rejected: { label: 'Rejected', tone: 'danger', detail: 'Rejected by the office.' },
  paid: { label: 'Paid', tone: 'success', detail: 'The office recorded this as paid.' },
};

/** True while a replayer holds a live claim on the item (it is being sent right now). */
function isBeingSent(item: QueuedItem, now: number): boolean {
  return item.claimedUntil != null && item.claimedUntil > now;
}

/** Local state of ONE queued write. Never returns a server state. */
export function workStateFromQueued(item: QueuedItem, now: number = Date.now()): WorkState {
  if (item.failed) return 'needs-retry';
  if (isBeingSent(item, now)) return 'sending';
  return 'saved-on-phone';
}

/** Worst-first precedence across several queued writes for one record. */
const LOCAL_PRECEDENCE: readonly WorkState[] = ['needs-retry', 'sending', 'saved-on-phone'];

/** Combined local state of every queued write for one record, or null when none. */
export function workStateFromQueue(
  items: readonly QueuedItem[],
  now: number = Date.now(),
): WorkState | null {
  if (items.length === 0) return null;
  const states = new Set(items.map((i) => workStateFromQueued(i, now)));
  return LOCAL_PRECEDENCE.find((s) => states.has(s)) ?? 'saved-on-phone';
}

export interface ServerWorkFacts {
  /** The server holds a filed record (report / claim row exists). */
  submitted: boolean;
  /** Approval outcome as the server reports it; null/undefined = not decided. */
  claimStatus?: 'PENDING' | 'APPROVED' | 'REJECTED' | null;
  /** Only `true` when the backend explicitly says this was paid. */
  paid?: boolean | null;
}

function serverWorkState(server: ServerWorkFacts | null | undefined): WorkState | null {
  if (!server) return null;
  if (server.paid === true) return 'paid';
  if (server.claimStatus === 'APPROVED') return 'approved';
  if (server.claimStatus === 'REJECTED') return 'rejected';
  if (server.submitted || server.claimStatus === 'PENDING') return 'submitted';
  return null;
}

/**
 * The state to show for one record. Local (queued) work wins: a newer edit
 * still on the phone must not be hidden behind an older server "Submitted".
 */
export function resolveWorkState(input: {
  queued?: readonly QueuedItem[];
  server?: ServerWorkFacts | null;
  now?: number;
}): WorkState | null {
  return workStateFromQueue(input.queued ?? [], input.now) ?? serverWorkState(input.server);
}

// ── Evidence (photos, signatures) ────────────────────────────────────────────

export type EvidenceState = 'on-phone' | 'uploading' | 'received' | 'needs-retry';

export const EVIDENCE_STATUS: Readonly<Record<EvidenceState, StatusWord>> = {
  'on-phone': {
    label: 'On this phone',
    tone: 'warning',
    detail: 'Kept on this phone until it can be sent.',
  },
  uploading: { label: 'Uploading', tone: 'info', detail: 'Uploading now.' },
  received: { label: 'Received', tone: 'success', detail: 'The office has this file.' },
  'needs-retry': {
    label: 'Needs retry',
    tone: 'danger',
    detail: 'Upload stopped. Open Sync to retry.',
  },
};

/**
 * A photo that did not upload AND was not kept on the phone (a flow that
 * uploads online-only). Distinct from `needs-retry`: there is nothing to retry.
 */
export const EVIDENCE_NOT_KEPT: StatusWord = {
  label: 'Not received',
  tone: 'danger',
  detail: 'Did not upload and was not kept on this phone. Take it again if it is needed.',
};

/**
 * Evidence state: a server URL (`/uploads/…`) means received; otherwise the
 * queued upload's state decides. Null when neither exists.
 */
export function resolveEvidenceState(input: {
  queued?: QueuedItem | null;
  serverUrl?: string | null;
  uploading?: boolean;
  now?: number;
}): EvidenceState | null {
  if (input.serverUrl) return 'received';
  if (input.uploading) return 'uploading';
  if (!input.queued) return null;
  const work = workStateFromQueued(input.queued, input.now);
  if (work === 'needs-retry') return 'needs-retry';
  return work === 'sending' ? 'uploading' : 'on-phone';
}

// ── Capture checklist (one photo category) ───────────────────────────────────

/**
 * State of ONE photo category. A count alone never says "done": a category
 * the flow requires today and that has nothing is `required-missing`, and
 * "All received" only when every photo in it is on the server.
 */
export type CaptureState =
  | 'required-missing'
  | 'not-taken'
  | 'needs-retry'
  | 'uploading'
  | 'on-phone'
  | 'all-received';

export const CAPTURE_STATUS: Readonly<Record<CaptureState, StatusWord>> = {
  'required-missing': { label: 'Required — missing', tone: 'danger', detail: 'This photo is required and has not been taken.' },
  'not-taken': { label: 'Not taken', tone: 'neutral', detail: 'Optional — no photo yet.' },
  'needs-retry': EVIDENCE_STATUS['needs-retry'],
  uploading: EVIDENCE_STATUS.uploading,
  'on-phone': EVIDENCE_STATUS['on-phone'],
  'all-received': { label: 'All received', tone: 'success', detail: 'The office has every photo in this group.' },
};

export interface CaptureCounts {
  received: number;
  onPhone: number;
  uploading?: number;
  needsRetry?: number;
}

/** Worst-first: anything stuck, then a required gap, then anything not yet on the server. */
export function resolveCaptureState(c: CaptureCounts & { required: boolean }): CaptureState {
  if ((c.needsRetry ?? 0) > 0) return 'needs-retry';
  const total = c.received + c.onPhone + (c.uploading ?? 0);
  if (total === 0) return c.required ? 'required-missing' : 'not-taken';
  if ((c.uploading ?? 0) > 0) return 'uploading';
  if (c.onPhone > 0) return 'on-phone';
  return 'all-received';
}

// ── Completion receipt headline ──────────────────────────────────────────────

/**
 * The receipt's headline for the record's work state. Only a server-held
 * record is "Submitted"; anything still on the phone says so, and a stopped
 * send never reads as done.
 */
export function receiptHeadline(state: WorkState): StatusWord {
  switch (state) {
    case 'saved-on-phone':
      return { label: 'Saved on this phone — waiting to send', tone: 'warning', detail: WORK_STATUS['saved-on-phone'].detail };
    case 'sending':
      return { label: 'Sending — not received yet', tone: 'info', detail: WORK_STATUS.sending.detail };
    case 'needs-retry':
      return { label: 'Not sent — needs retry', tone: 'danger', detail: WORK_STATUS['needs-retry'].detail };
    default:
      return WORK_STATUS[state];
  }
}

// ── Photo recovery (Sync screen) ─────────────────────────────────────────────

/**
 * Plain-language next step for one queued photo, in the evidence vocabulary.
 * `lastStatus` is the queue item's last HTTP status (0 = no response).
 */
export function photoRecoveryHint(state: EvidenceState, lastStatus: number | undefined, online: boolean): string {
  if (state === 'received') return EVIDENCE_STATUS.received.detail;
  if (state === 'uploading') return 'Uploading now — keep the app open.';
  if (state === 'on-phone') {
    return online ? 'It sends automatically — or tap Retry now.' : 'It sends automatically when you are back online.';
  }
  const status = lastStatus ?? 0;
  if (status === 401 || status === 403) return 'Sign in again, then tap Retry now.';
  if (status === 413 || status === 415) {
    return 'The office refused this file. Take the photo again in the form, then delete this copy.';
  }
  return 'Tap Retry now. If it fails again, take the photo again in the form and delete this copy.';
}

// ── Visit / job ──────────────────────────────────────────────────────────────

export type VisitState = 'not-started' | 'in-progress' | 'visit-done' | 'unsuccessful' | 'job-completed';

export const VISIT_STATUS: Readonly<Record<VisitState, StatusWord>> = {
  'not-started': { label: 'Not started', tone: 'neutral', detail: 'You have not started this visit.' },
  'in-progress': { label: 'In progress', tone: 'info', detail: 'You started this visit.' },
  'visit-done': {
    label: 'Your visit is done',
    tone: 'success',
    detail: 'Your part is finished. The job stays open until the office closes it.',
  },
  unsuccessful: { label: 'Unsuccessful visit', tone: 'warning', detail: 'This visit was marked unsuccessful.' },
  'job-completed': { label: 'Job completed', tone: 'success', detail: 'The whole job is closed.' },
};

export interface VisitFacts {
  /** Whole-job status from the server (e.g. 'COMPLETED', 'READY_RETURN'). */
  jobStatus?: string | null;
  started?: boolean | null;
  completed?: boolean | null;
  unsuccessful?: boolean | null;
}

/** Job closure wins only on the job's own status — never inferred from a visit. */
export function resolveVisitState(f: VisitFacts): VisitState {
  if ((f.jobStatus ?? '').toUpperCase() === 'COMPLETED') return 'job-completed';
  if (f.unsuccessful) return 'unsuccessful';
  if (f.completed) return 'visit-done';
  if (f.started) return 'in-progress';
  return 'not-started';
}

// ── Queue summary (sync indicator) ───────────────────────────────────────────

export interface QueueSummaryInput {
  online: boolean;
  pending: number;
  failed: number;
  storageError: boolean;
}

/** One phrase for the whole phone queue — header sync indicator and summaries. */
export function queueSummary(q: QueueSummaryInput): StatusWord {
  if (q.storageError) {
    return {
      label: 'Check Sync',
      tone: 'warning',
      detail: 'This phone could not read its saved work. Open Sync.',
    };
  }
  if (q.failed > 0) {
    return { label: `${q.failed} need${q.failed === 1 ? 's' : ''} retry`, tone: 'danger', detail: WORK_STATUS['needs-retry'].detail };
  }
  if (q.pending > 0) {
    return {
      label: `${q.pending} waiting to send`,
      tone: 'warning',
      detail: q.online ? 'Sending shortly.' : 'Offline — will send when you reconnect.',
    };
  }
  if (!q.online) {
    return { label: 'Offline', tone: 'neutral', detail: 'Nothing waiting to send.' };
  }
  return { label: 'All sent', tone: 'success', detail: 'Nothing waiting to send.' };
}

// ── Visit actions: what one press changes ────────────────────────────────────

export type ActionEffect =
  | 'depart'
  | 'start'
  | 'start-with-reading'
  | 'collected'
  | 'delivered'
  | 'delivered-collected'
  | 'return'
  | 'visit-done'
  | 'close-rental-collected'
  | 'submit-report'
  | 'submit-to-workshop'
  | 'reopen'
  | 'breakdown-report'
  | 'create-recovery'
  | 'create-recovery-offline';

/**
 * One sentence under the primary action saying what it changes. A visit
 * action never claims to close the whole job; a press made offline never
 * claims the office has it.
 */
export const ACTION_EFFECT: Readonly<Record<ActionEffect, string>> = {
  depart: 'Tap when you leave for the job — the office clock records the time.',
  start: 'Starts your visit and unlocks the form. Photos can be added before you start.',
  'start-with-reading': 'Asks for the dashboard reading, then starts your visit.',
  collected: 'Records that you have collected the vehicle.',
  delivered: 'Records that the customer has the vehicle.',
  'delivered-collected': 'Records the hand-over and the collection back in one step.',
  return: 'Records that the vehicle is back with the customer.',
  'visit-done': 'Marks only your visit as done — the job stays open.',
  'close-rental-collected': 'Records the collection and completes your visit.',
  'submit-report': 'Files your report. The job closes unless other visits are still open.',
  'submit-to-workshop': 'Files your report — the job moves to Workshop for the CCE.',
  reopen: 'Asks the CCE to reopen this completed job.',
  'breakdown-report': 'Files your breakdown report with the office.',
  'create-recovery': 'Creates the recovery job and adds it to the Recovery list.',
  'create-recovery-offline': 'Saves the job on this phone — it is created once you are back online.',
};

// ── Office approval (claims, Job Statement rows) ─────────────────────────────

export type ApprovalBucket = 'pending' | 'approved' | 'rejected';

/**
 * Server approval status → bucket. Only an explicit APPROVED / BILLED is
 * approved and only REJECTED is rejected — anything else (SUBMITTED,
 * PENDING, unknown) stays pending, so submitted money is never promoted.
 */
export function approvalBucket(status: string | null | undefined): ApprovalBucket {
  const s = (status ?? '').toUpperCase();
  if (s === 'APPROVED' || s === 'BILLED') return 'approved';
  if (s === 'REJECTED') return 'rejected';
  return 'pending';
}

export const APPROVAL_STATUS: Readonly<Record<ApprovalBucket, StatusWord>> = {
  pending: { label: 'Awaiting approval', tone: 'warning', detail: 'The office has it. It is not approved yet.' },
  approved: WORK_STATUS.approved,
  rejected: WORK_STATUS.rejected,
};

/** Badge word for one server approval status. BILLED = approved and billed to the customer — never "Paid". */
export function approvalWord(status: string | null | undefined): StatusWord {
  if ((status ?? '').toUpperCase() === 'BILLED') {
    return { label: 'Approved · billed', tone: 'success', detail: 'Approved and billed to the customer.' };
  }
  return APPROVAL_STATUS[approvalBucket(status)];
}
