/**
 * Pure rules for AI-drafted Command Center jobs (assistant "create job").
 * No I/O: the server resolver (src/server/aiJobs/draftJobs.ts) and the
 * assistant's draft card both build on these.
 */

/** Lanes a draft may target. The legacy combined RETURNS lane is never offered (the form hides it too). */
export type DraftLane =
  | '0930'
  | '1130'
  | '1330'
  | 'OPEN_RENTAL'
  | 'CLOSE_RENTAL'
  | 'SAFEKEEPING'
  | 'TEST_DRIVE'
  | 'WAITLIST'
  | 'BREAKDOWN';

/** ready/warn can be created from the card; needs/blocked/override cannot. */
export type DraftStatus = 'ready' | 'needs' | 'warn' | 'blocked' | 'override';

export interface JobDraftRow {
  key: string;
  vehicleNumber: string;
  date: string;
  timeSlot: DraftLane | '';
  jobTime: string;
  workshop: string;
  scope: string;
  replacementDecision: 'NEEDED' | 'NONE' | '';
  replacementVehicleModel: string;
  rplVehLocation: string;
  username: string;
  userEmail: string;
  remarks: string;
  vehicleModel: string;
  company: string;
  jobPic: string;
  earlyJob: boolean;
  status: DraftStatus;
  missing: string[];
  notes: string[];
}

export interface JobDraftResult {
  rows: JobDraftRow[];
}

export const MAX_DRAFT_ROWS = 20;

/** "HH:MM" → minutes since midnight. */
function minutes(time: string): number {
  const [h, m] = time.split(':').map(Number);
  return h * 60 + m;
}

/** Timed slot for a Job Time: before 11:30 → 09:30, 11:30–13:29 → 11:30, 13:30 or later → 13:30. */
export function slotForTime(jobTime: string): '0930' | '1130' | '1330' {
  const t = minutes(jobTime);
  if (t < 11 * 60 + 30) return '0930';
  if (t < 13 * 60 + 30) return '1130';
  return '1330';
}

const norm = (v: string): string => v.toLowerCase().replace(/[\s_:./-]+/g, ' ').trim();

const LANE_WORDS: ReadonlyArray<[DraftLane, readonly string[]]> = [
  ['0930', ['0930', '09 30', '9 30', 'morning']],
  ['1130', ['1130', '11 30']],
  ['1330', ['1330', '13 30', '1 30', 'afternoon']],
  ['OPEN_RENTAL', ['open rental']],
  ['CLOSE_RENTAL', ['close rental']],
  ['SAFEKEEPING', ['safekeeping', 'safekeeping vehicle', 'safe keeping']],
  ['TEST_DRIVE', ['test drive', 'self drive', 'test drive self drive']],
  ['WAITLIST', ['waitlist', 'wait list']],
  ['BREAKDOWN', ['breakdown']],
];

/**
 * Lane from the model's lane words, or null. Open/Close Rental lane keys are
 * accepted only as the exact keys: on PROD "Open Rental" is a job scope inside
 * a timed slot, so plain words stay a scope, not a lane.
 */
export function laneFromWords(raw: string): DraftLane | null {
  const key = raw.trim();
  if (key === 'OPEN_RENTAL' || key === 'CLOSE_RENTAL') return key;
  const n = norm(raw);
  if (!n) return null;
  for (const [lane, words] of LANE_WORDS) {
    if (lane === 'OPEN_RENTAL' || lane === 'CLOSE_RENTAL') continue;
    if (words.includes(n)) return lane;
  }
  return null;
}

/** List entry matching `raw` exactly, then ignoring case and spacing; null when none. */
export function matchListItem(raw: string, list: readonly string[]): string | null {
  if (!raw.trim()) return null;
  if (list.includes(raw)) return raw;
  const want = raw.toLowerCase().replace(/\s+/g, ' ').trim();
  return list.find((item) => item.toLowerCase().replace(/\s+/g, ' ').trim() === want) ?? null;
}

type RequiredFacts = Pick<JobDraftRow, 'vehicleNumber' | 'replacementDecision' | 'date' | 'timeSlot' | 'workshop' | 'scope'>;

/** Missing required fields, labelled and ordered as the New Job form's createJobChecks. */
export function missingRequired(row: RequiredFacts): string[] {
  const missing: string[] = [];
  if (!row.vehicleNumber.trim()) missing.push('Vehicle plate');
  if (row.replacementDecision !== 'NEEDED' && row.replacementDecision !== 'NONE') missing.push('Replacement vehicle');
  if (!row.date.trim()) missing.push('Date');
  if (!row.timeSlot) missing.push('Time slot');
  if (!row.workshop.trim() && !row.scope.trim()) missing.push('Workshop and job scope');
  return missing;
}

export function isTickable(status: DraftStatus): boolean {
  return status === 'ready' || status === 'warn';
}
