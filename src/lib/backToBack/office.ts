// Office-side Back-To-Back vocabulary (Command Center chip, live toast, job
// panel). Pure, client-safe. R = customer car handed back; A = replacement
// still with the customer; B = customer's other car collected instead.
import { BACK_TO_BACK_REASON_CODES, type BackToBackReasonCode, type BackToBackRecord } from './types';
import { BACK_TO_BACK_REASON_LABELS } from './reasons';

/** One ledger row as GET /api/back-to-back returns it. */
export interface BackToBackOfficeRow extends BackToBackRecord {
  /** Whole days since the Back-To-Back (a chain: since its first link) to close/undo, or now. */
  daysPending: number;
  sourceJobStatus: string | null;
  sourceJobRef: string | null;
  bJobStatus: string | null;
  bJobRef: string | null;
  /** OPEN, but B's job is already completed, cancelled or failed: the office must confirm A. */
  bJobClosed: boolean;
}

/** Flag on an OPEN row whose B job closed without collecting A. */
export const B_JOB_CLOSED_FLAG = 'B job closed — confirm A';

/** Office status wording (job panel, chip list, report). OPEN = A still owed, collection to be rescheduled. */
export const BACK_TO_BACK_STATUS_LABELS: Readonly<Record<BackToBackRecord['status'], string>> = {
  OPEN: 'Pending reschedule',
  CLOSED: 'Closed',
  UNDONE: 'Undone',
};

/** Link to a job on the Command Center (the ?job= deep link). */
export function commandCenterJobHref(jobId: string): string {
  return `/command-center?job=${encodeURIComponent(jobId)}`;
}

// ── Live toast for 'backToBack:created' ─────────────────────────────────────

export interface BackToBackCreatedPayload {
  id?: number;
  sourceJobId?: string;
  bJobId?: string;
  company?: string;
  customerVehicle?: string;
  plannedVehicle?: string;
  actualVehicle?: string;
  /** Reason code. */
  reason?: string;
  /** Reason as one line (Other carries its text). */
  reasonLine?: string;
}

const clean = (v: unknown, max: number): string =>
  typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '';

function reasonOf(p: BackToBackCreatedPayload): string {
  const line = clean(p.reasonLine, 520);
  if (line) return line;
  const code = clean(p.reason, 30);
  return (BACK_TO_BACK_REASON_CODES as readonly string[]).includes(code)
    ? BACK_TO_BACK_REASON_LABELS[code as BackToBackReasonCode]
    : 'Not given';
}

/**
 * "Back-To-Back at {Company}: {R} returned, {B} collected instead of {A}.
 * Reason: {reason}. Replacement {A} needs rescheduling." — with a View link to
 * R's job. Null for a payload without the three plates.
 */
export function backToBackCreatedToast(payload: unknown): { message: string; action: { label: string; href: string } } | null {
  const p = (payload ?? {}) as BackToBackCreatedPayload;
  const R = clean(p.customerVehicle, 20);
  const A = clean(p.plannedVehicle, 20);
  const B = clean(p.actualVehicle, 20);
  if (!R || !A || !B) return null;
  const company = clean(p.company, 200) || 'the customer';
  const jobId = clean(p.sourceJobId, 100);
  return {
    message: `Back-To-Back at ${company}: ${R} returned, ${B} collected instead of ${A}. `
      + `Reason: ${reasonOf(p)}. Replacement ${A} needs rescheduling.`,
    action: { label: 'View', href: jobId ? commandCenterJobHref(jobId) : '/command-center' },
  };
}
