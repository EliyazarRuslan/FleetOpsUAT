/**
 * The Incidents view on /accidents (spec 2026-10-23 §5): new-style cases
 * (incident_no set) with status, severity, days down and claim state. The
 * same filters drive the list, its counts and the .xlsx export; they travel
 * in the page URL and the API query string under these names.
 */
import { z } from 'zod';
import { ACCIDENT_STATUSES, CLAIM_STATUSES, SEVERITIES, type AccidentSeverity, type AccidentStatus } from './vocabulary';

export const INCIDENT_PAGE_SIZE = 25;
/** Hard cap on one export (the register is a few thousand rows at most). */
export const INCIDENT_EXPORT_MAX = 5000;

export type ClaimStatus = (typeof CLAIM_STATUSES)[number];

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use yyyy-mm-dd');
const blankToUndefined = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? undefined : v);
const opt = <T extends z.ZodType>(s: T) => z.preprocess(blankToUndefined, s.optional());

export const incidentQuerySchema = z.object({
  status: opt(z.union([z.enum(ACCIDENT_STATUSES), z.literal('OPEN')])),
  severity: opt(z.enum(SEVERITIES)),
  claimStatus: opt(z.enum(CLAIM_STATUSES)),
  from: opt(day),
  to: opt(day),
  q: opt(z.string().trim().max(60)),
  page: z.preprocess(blankToUndefined, z.coerce.number().int().min(1).max(10_000).default(1)),
});
export type IncidentQuery = z.infer<typeof incidentQuerySchema>;

/** Filter keys shared by the page URL, the list API and the export link. */
export const INCIDENT_FILTER_KEYS = ['status', 'severity', 'claimStatus', 'from', 'to', 'q'] as const;
export type IncidentFilterKey = (typeof INCIDENT_FILTER_KEYS)[number];

export interface IncidentRow {
  id: string;
  incidentNo: string;
  vehicleNo: string;
  status: AccidentStatus;
  severity: AccidentSeverity | null;
  /** Whole days from the accident (or the report) to clearance, or to today while open. */
  daysDown: number | null;
  claimStatus: ClaimStatus | null;
  insurer: string | null;
  workshop: string | null;
  accidentAt: string | null;
  updatedAt: string;
}

export interface IncidentListResponse {
  rows: IncidentRow[];
  total: number;
  page: number;
  pageSize: number;
  /** Cases per status across the whole register (ignores filters), for the strip. */
  counts: Partial<Record<AccidentStatus, number>>;
}
