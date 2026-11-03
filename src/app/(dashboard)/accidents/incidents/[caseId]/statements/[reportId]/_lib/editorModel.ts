/**
 * Pure rules of the office SAS editor (spec 2026-10-23 §4–§5): save-status
 * words, error → message mapping, and server sign issues → wizard steps.
 */
import type { Issue, StepId } from '@/lib/accidents/mobile/steps';
import type { ReportStatus } from '@/lib/accidents/vocabulary';
import { IncidentApiError } from '@/app/(dashboard)/accidents/_lib/incidentApi';

export type SaveState = 'idle' | 'saving' | 'saved' | 'conflict' | 'error';

export interface SaveStatus {
  state: SaveState;
  message: string;
}

export const IDLE: SaveStatus = { state: 'idle', message: '' };

const SAVE_LABEL: Record<SaveState, string> = {
  idle: '',
  saving: 'Saving…',
  saved: 'Saved',
  conflict: 'Changed elsewhere',
  error: "Couldn't save",
};

export const saveLabel = (state: SaveState): string => SAVE_LABEL[state];

const RELOAD_CODES = new Set(['CONFLICT', 'NOT_DRAFT']);

/** A failed autosave: a stale revision / locked statement needs a reload, anything else a retry. */
export function saveFailure(error: unknown): SaveStatus {
  if (error instanceof IncidentApiError && error.status === 409 && RELOAD_CODES.has(error.code ?? '')) {
    const message = error.code === 'NOT_DRAFT'
      ? 'This statement was signed or cancelled elsewhere. Reload to see it.'
      : 'Someone else changed this statement. Reload to continue — your last edit was not saved.';
    return { state: 'conflict', message };
  }
  if (error instanceof IncidentApiError && error.status === 403) {
    return { state: 'error', message: "You don't have permission to fill statements." };
  }
  return { state: 'error', message: error instanceof Error && error.message ? error.message : "Couldn't save the statement." };
}

/** Why the statement could not be opened. */
export function loadErrorText(error: unknown): string {
  if (error instanceof IncidentApiError && error.status === 403) return "You don't have permission to fill statements.";
  if (error instanceof IncidentApiError && error.status === 404) return 'This statement was not found. It may belong to another incident.';
  return error instanceof Error && error.message ? error.message : "Couldn't load the statement.";
}

const SECTION_STEP: Record<string, StepId> = {
  accident: 'accident', driver: 'driver', conditions: 'conditions', parties: 'parties',
  sketch: 'sketch', checklist: 'photos', declaration: 'review', insured: 'review',
};

export const stepForPath = (path: string): StepId => SECTION_STEP[path.split('.')[0]] ?? 'review';

/** The sign route's `issues` (zod paths) as wizard issues. */
export function serverIssues(list: ReadonlyArray<{ path: string; message: string }>): Issue[] {
  return list.map((i) => ({ step: stepForPath(i.path), path: i.path, message: i.message }));
}

/** Local completeness first, then anything only the server reported (one per path). */
export function mergeIssues(local: readonly Issue[], server: readonly Issue[]): Issue[] {
  const seen = new Set(local.map((i) => i.path));
  return [...local, ...server.filter((i) => !seen.has(i.path))];
}

/** A failed signing: the message to show and the field issues to mark. */
export function signFailure(error: unknown): { message: string; issues: Issue[] } {
  if (error instanceof IncidentApiError && error.status === 400 && error.issues.length > 0) {
    return { message: `${error.message} — check the steps marked to fix.`, issues: serverIssues(error.issues) };
  }
  if (error instanceof IncidentApiError && error.status === 403) {
    return { message: "You don't have permission to fill statements.", issues: [] };
  }
  return { message: error instanceof Error && error.message ? error.message : "Couldn't sign the statement.", issues: [] };
}

/** Multipart body of POST …/sign: PNG signatures drawn on the office pad. */
export function signFormData(driver: Blob, policyholder: Blob | null): FormData {
  const body = new FormData();
  body.append('driver', driver, 'driver.png');
  if (policyholder) body.append('policyholder', policyholder, 'policyholder.png');
  return body;
}

/** Signed / void statements (or one just signed here) never edit again. */
export const isLocked = (status: ReportStatus | undefined, signedHere: boolean): boolean =>
  signedHere || (status !== undefined && status !== 'DRAFT');

const STATUS_WORD: Record<ReportStatus, { label: string; tone: 'warning' | 'success' | 'neutral' }> = {
  DRAFT: { label: 'Draft', tone: 'warning' },
  SIGNED: { label: 'Signed', tone: 'success' },
  VOID: { label: 'Cancelled', tone: 'neutral' },
};

export const statusWord = (status: ReportStatus) => STATUS_WORD[status];

/** The incident drawer this statement belongs to. */
export const caseHref = (caseId: string): string => `/accidents?tab=incidents&case=${encodeURIComponent(caseId)}`;
