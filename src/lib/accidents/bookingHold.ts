/**
 * Booking guard rules (spec 2026-10-23 §6), shared by the server helper
 * `vehicleAccidentHold()` and the UI that explains a hold.
 *
 * Incident cases (incident_no set): BLOCK while the case is MAJOR or the
 * vehicle is physically out of service (TOWED / IN_WORKSHOP / UNDER_REPAIR /
 * QC); WARN while it is MINOR or still REPORTED; CLOSED ("Repaired & cleared")
 * clears it. Legacy register rows never block — they WARN only while their
 * section says the repair is still open (pre-workshop or in the workshop).
 */
import { z } from 'zod';
import { isRepairedSection } from './statusSync';
import {
  STATUS_LABELS, effectiveStatus, isAccidentStatus, type AccidentSeverity, type AccidentStatus,
} from './vocabulary';

export const HOLD_LEVELS = ['NONE', 'WARN', 'BLOCK'] as const;
export type HoldLevel = (typeof HOLD_LEVELS)[number];

export interface AccidentHold {
  level: HoldLevel;
  plate: string;
  caseId: string | null;
  incidentNo: string | null;
  status: AccidentStatus | null;
  severity: AccidentSeverity | null;
}

/** The fc_accident_cases columns the guard reads (one row per candidate case). */
export interface HoldRow {
  id: string;
  incident_no: string | null;
  status: string | null;
  severity: string | null;
  section: string | null;
}

const BLOCKING_STATUSES: ReadonlySet<string> = new Set(['TOWED', 'IN_WORKSHOP', 'UNDER_REPAIR', 'QC']);

/**
 * Legacy bands where the repair is still open. "Repair done — pending billing"
 * and the bill-on-close-rental bands are money follow-ups on a repaired car.
 */
export const LEGACY_OPEN_SECTIONS: readonly string[] = [
  'Active Backlog',
  'In Workshop',
  'AETOS (PENDING FOR ARRANGEMENT)',
  'CERTIS (PENDING FOR ARRANGEMENT)',
  'PENDING FOR ARRANGEMENT (DURING NEXT SERVICING APPOINTMENT)4771',
];

const isIncident = (r: HoldRow): boolean => Boolean(r.incident_no) && isAccidentStatus(r.status);

/**
 * The status the guard judges an incident case by. A register that says
 * "repaired" while the status is still open (a status sync that failed) reads
 * as QC — what the sync would have written — so it is held until the office
 * clears it: never released early (NONE), never stuck on a stale stage.
 */
function holdStatus(r: HoldRow): AccidentStatus {
  const status = effectiveStatus(r);
  return isIncident(r) && status !== 'CLOSED' && isRepairedSection(r.section) ? 'QC' : status;
}

export function classifyHoldRow(r: HoldRow): HoldLevel {
  if (!isIncident(r)) return r.section && LEGACY_OPEN_SECTIONS.includes(r.section) ? 'WARN' : 'NONE';
  const status = holdStatus(r);
  if (status === 'CLOSED') return 'NONE';
  if (r.severity === 'MAJOR' || BLOCKING_STATUSES.has(status)) return 'BLOCK';
  return 'WARN';
}

const RANK: Record<HoldLevel, number> = { NONE: 0, WARN: 1, BLOCK: 2 };

const noHold = (plate: string): AccidentHold => ({
  level: 'NONE', plate, caseId: null, incidentNo: null, status: null, severity: null,
});

/** Worst hold across a plate's candidate cases; ties keep the earliest row (callers order newest first). */
export function worstHold(plate: string, rows: readonly HoldRow[]): AccidentHold {
  let best: { row: HoldRow; level: HoldLevel } | null = null;
  for (const r of rows) {
    const level = classifyHoldRow(r);
    if (level !== 'NONE' && (!best || RANK[level] > RANK[best.level])) best = { row: r, level };
  }
  if (!best) return noHold(plate);
  const { row, level } = best;
  return {
    level,
    plate,
    caseId: row.id,
    incidentNo: isIncident(row) ? row.incident_no : null,
    status: holdStatus(row),
    severity: row.severity === 'MAJOR' || row.severity === 'MINOR' ? row.severity : null,
  };
}

/** Worst of several holds (a job can dispatch two plates). */
export function worstOf(holds: readonly AccidentHold[]): AccidentHold | null {
  return holds.reduce<AccidentHold | null>((acc, h) => (h.level !== 'NONE' && (!acc || RANK[h.level] > RANK[acc.level]) ? h : acc), null);
}

export const HOLD_OVERRIDE_MIN = 10;
export const HOLD_OVERRIDE_MAX = 500;

/** `accidentHoldOverride` in a booking body. */
export const holdOverrideSchema = z.strictObject({
  reason: z.string().trim()
    .min(HOLD_OVERRIDE_MIN, `Give a reason of at least ${HOLD_OVERRIDE_MIN} characters`)
    .max(HOLD_OVERRIDE_MAX),
});
export type HoldOverride = z.infer<typeof holdOverrideSchema>;

export const ACCIDENT_HOLD_CODE = 'ACCIDENT_HOLD';

/* ── Client helpers ─────────────────────────────────────────────────────── */

export const holdCaseHref = (caseId: string): string => `/accidents?tab=incidents&case=${encodeURIComponent(caseId)}`;

export function holdHeadline(hold: Pick<AccidentHold, 'plate' | 'incidentNo' | 'status'>): string {
  const stage = hold.status ? ` (${STATUS_LABELS[hold.status]})` : '';
  return hold.incidentNo
    ? `${hold.plate} has open accident case ${hold.incidentNo}${stage}.`
    : `${hold.plate} has an open accident case${stage}.`;
}

export interface HoldConflict {
  hold: AccidentHold;
  canOverride: boolean;
  message: string;
}

const str = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);

/** A 409 ACCIDENT_HOLD response body → the hold it reports; anything else → null. */
export function parseHoldConflict(status: number, body: unknown): HoldConflict | null {
  if (status !== 409 || !body || typeof body !== 'object') return null;
  const b = body as Record<string, unknown>;
  if (b.code !== ACCIDENT_HOLD_CODE) return null;
  return {
    hold: {
      level: 'BLOCK',
      plate: str(b.plate) ?? '',
      caseId: str(b.caseId),
      incidentNo: str(b.incidentNo),
      status: isAccidentStatus(b.status) ? b.status : null,
      severity: b.severity === 'MAJOR' || b.severity === 'MINOR' ? b.severity : null,
    },
    canOverride: b.canOverride === true,
    message: str(b.error) ?? 'This vehicle is on accident hold',
  };
}
