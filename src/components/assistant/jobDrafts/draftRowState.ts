import type { DraftStatus, JobDraftResult, JobDraftRow } from '@/lib/aiJobs/draftRules';

/** One draft row's create progress on the card (stored with the chat history). */
export type DraftRowState =
  | { phase: 'idle' }
  | { phase: 'creating' }
  /** vehicleNumber/date only when saved through Edit with values different from the draft. */
  | { phase: 'created'; lane: string; movedToWaitlist: boolean; vehicleNumber?: string; date?: string }
  | { phase: 'failed'; error: string };

export const INTERRUPTED = 'Interrupted — check the board before trying again';

const isObj = (v: unknown): v is Record<string, unknown> => Boolean(v) && typeof v === 'object' && !Array.isArray(v);

const STATUSES: readonly DraftStatus[] = ['ready', 'needs', 'warn', 'blocked', 'override'];
const text = (v: unknown): string => (typeof v === 'string' ? v : '');
const texts = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

/** One stored row with every field present; an unknown status reads as blocked (never creatable). */
function readRow(r: Record<string, unknown>): JobDraftRow {
  const decision = r.replacementDecision === 'NEEDED' || r.replacementDecision === 'NONE' ? r.replacementDecision : '';
  return {
    key: text(r.key),
    vehicleNumber: text(r.vehicleNumber),
    date: text(r.date),
    timeSlot: text(r.timeSlot) as JobDraftRow['timeSlot'],
    jobTime: text(r.jobTime),
    workshop: text(r.workshop),
    scope: text(r.scope),
    replacementDecision: decision,
    replacementVehicleModel: text(r.replacementVehicleModel),
    rplVehLocation: text(r.rplVehLocation),
    username: text(r.username),
    userEmail: text(r.userEmail),
    remarks: text(r.remarks),
    vehicleModel: text(r.vehicleModel),
    company: text(r.company),
    jobPic: text(r.jobPic),
    earlyJob: r.earlyJob === true,
    status: STATUSES.includes(r.status as DraftStatus) ? (r.status as DraftStatus) : 'blocked',
    missing: texts(r.missing),
    notes: texts(r.notes),
  };
}

/** Drafts from the server or stored history, normalised so a damaged row cannot crash the card. */
export function readStoredDrafts(v: unknown): JobDraftResult | undefined {
  if (!isObj(v) || !Array.isArray(v.rows)) return undefined;
  const rows = v.rows.filter(isObj).filter((r) => typeof r.key === 'string' && typeof r.vehicleNumber === 'string').map(readRow);
  return rows.length ? { rows } : undefined;
}

function readRowState(v: unknown): DraftRowState | null {
  if (!isObj(v)) return null;
  switch (v.phase) {
    case 'created':
      return {
        phase: 'created',
        lane: String(v.lane ?? ''),
        movedToWaitlist: v.movedToWaitlist === true,
        ...(typeof v.vehicleNumber === 'string' ? { vehicleNumber: v.vehicleNumber } : {}),
        ...(typeof v.date === 'string' ? { date: v.date } : {}),
      };
    case 'failed':
      return { phase: 'failed', error: String(v.error ?? '') };
    // A create that never reported back may or may not have saved: never offer it as fresh.
    case 'creating':
      return { phase: 'failed', error: INTERRUPTED };
    default:
      return null;
  }
}

/** Stored per-row states; unknown entries dropped, interrupted creates become failures. */
export function readStoredDraftState(v: unknown): Record<string, DraftRowState> | undefined {
  if (!isObj(v)) return undefined;
  const out: Record<string, DraftRowState> = {};
  for (const [key, raw] of Object.entries(v)) {
    const s = readRowState(raw);
    if (s) out[key] = s;
  }
  return Object.keys(out).length ? out : undefined;
}
