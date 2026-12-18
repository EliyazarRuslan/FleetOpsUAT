/**
 * Plain-language recovery for queued (non-photo) work on the Sync screen,
 * in the shared work vocabulary. Photos use `photoRecoveryHint`.
 */
import { SIGNATURES_MISSING_CODE } from '@/lib/offline/conflict409';
import type { QueuedItem } from '@/lib/offline/queue';
import type { WorkState } from './statusLanguage';

/** Kinds whose 403/409 means "not your job / decision pending", never an expired session. */
const JOB_START_KINDS = new Set(['job-check-in', 'job-start']);

// Job starts can succeed after an office decision, and submits after voucher signing.
export function isDeadEndConflict(item: QueuedItem): boolean {
  return Boolean(item.failed && item.conflictOn409 && item.lastStatus === 409
    && item.kind !== 'job-start' && item.lastCode !== SIGNATURES_MISSING_CODE);
}

/** One queued write's local state; a live claim means it is being sent right now. */
export function queuedWorkState(failed: boolean | undefined, liveClaim: boolean): WorkState {
  if (failed) return 'needs-retry';
  return liveClaim ? 'sending' : 'saved-on-phone';
}

function failedHint(kind: string, status: number): string {
  if (status === 401 || (status === 403 && !JOB_START_KINDS.has(kind))) return 'Sign in again, then tap Retry now.';
  if (status === 403) return 'Ask the office to assign this job to you, then tap Retry now.';
  if (status === 404) return 'The job no longer exists on the server. Check with the office, then discard this copy.';
  if (status === 400 || status === 422) {
    return 'The office could not accept these details. Check the job in the app, then tap Retry now — or tell the office.';
  }
  return 'Tap Retry now. If it keeps failing, tell the office before you discard anything.';
}

/**
 * Next step for one queued write. `lastStatus` 0/undefined = no response.
 * `mileageRefused`: set aside for a Current Mileage below the last service
 * reading (`QueuedItem.needsAttention`) — only a corrected form can succeed.
 */
export function workRecoveryHint(
  state: WorkState,
  kind: string,
  lastStatus: number | undefined,
  online: boolean,
  mileageRefused = false,
): string {
  if (state === 'sending') return 'Sending now — keep the app open.';
  if (state === 'saved-on-phone') {
    return online ? 'It sends automatically — or tap Retry now.' : 'It sends automatically when you are back online.';
  }
  if (mileageRefused) return 'Open the job, correct the Current Mileage, then submit again.';
  return failedHint(kind, lastStatus ?? 0);
}

/** Sync header line, in the same words as the header SyncIndicator. */
export function syncSubtitle(q: { online: boolean; pending: number; failed: number }): string | undefined {
  if (q.pending === 0) return undefined;
  const waiting = q.pending - q.failed;
  if (!q.online) return `Offline — ${q.pending} waiting to send. They send when you reconnect.`;
  if (q.failed === 0) return `${q.pending} waiting to send`;
  const retry = `${q.failed} need${q.failed === 1 ? 's' : ''} retry`;
  return waiting > 0 ? `${waiting} waiting to send · ${retry}` : retry;
}

