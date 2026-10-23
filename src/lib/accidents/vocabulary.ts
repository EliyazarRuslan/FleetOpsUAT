/**
 * Accident management vocabulary (spec 2026-10-23 §3). Shared by the DDL
 * CHECK constraints (src/server/accidents/schema.ts builds its IN-lists from
 * these arrays), the zod schemas and the UI, so the three cannot drift.
 *
 * Legacy cases (status NULL) keep `section` as the only truth; a new case's
 * status change also writes the matching section so the existing Backlog /
 * Repair Done registers keep agreeing.
 */
import { registerOfSection } from '@/lib/accidentCases';

export const ACCIDENT_STATUSES = ['REPORTED', 'TOWED', 'IN_WORKSHOP', 'UNDER_REPAIR', 'QC', 'CLOSED'] as const;
export type AccidentStatus = (typeof ACCIDENT_STATUSES)[number];

export const STATUS_LABELS: Record<AccidentStatus, string> = {
  REPORTED: 'Reported',
  TOWED: 'Towed',
  IN_WORKSHOP: 'In workshop',
  UNDER_REPAIR: 'Under repair',
  QC: 'Quality check',
  CLOSED: 'Repaired & cleared',
};

/** Allowed moves, in button order. Forward steps plus the corrections ops need. */
const TRANSITIONS: Record<AccidentStatus, readonly AccidentStatus[]> = {
  REPORTED: ['TOWED', 'IN_WORKSHOP', 'CLOSED'],
  TOWED: ['REPORTED', 'IN_WORKSHOP'],
  IN_WORKSHOP: ['REPORTED', 'UNDER_REPAIR'],
  UNDER_REPAIR: ['IN_WORKSHOP', 'QC'],
  QC: ['UNDER_REPAIR', 'CLOSED'],
  CLOSED: ['REPORTED'],
};

export function isAccidentStatus(value: unknown): value is AccidentStatus {
  return typeof value === 'string' && (ACCIDENT_STATUSES as readonly string[]).includes(value);
}

export function nextStatuses(from: AccidentStatus): readonly AccidentStatus[] {
  return TRANSITIONS[from] ?? [];
}

export function canTransition(from: AccidentStatus, to: AccidentStatus): boolean {
  return isAccidentStatus(from) && nextStatuses(from).includes(to);
}

/**
 * Shortest chain of allowed moves from `from` to `to` (excluding `from`), or
 * null when `to` cannot be reached. Lets an automatic move (workshop
 * completion) go through canTransition one step at a time.
 */
export function transitionPath(from: AccidentStatus, to: AccidentStatus): AccidentStatus[] | null {
  if (from === to) return [];
  const seen = new Set<AccidentStatus>([from]);
  let frontier: AccidentStatus[][] = [[]];
  let heads: AccidentStatus[] = [from];
  while (heads.length > 0) {
    const nextFrontier: AccidentStatus[][] = [];
    const nextHeads: AccidentStatus[] = [];
    for (const [i, head] of heads.entries()) {
      for (const step of nextStatuses(head)) {
        if (seen.has(step)) continue;
        const path = [...frontier[i], step];
        if (step === to) return path;
        seen.add(step);
        nextFrontier.push(path);
        nextHeads.push(step);
      }
    }
    frontier = nextFrontier;
    heads = nextHeads;
  }
  return null;
}

const ACTIVE_BACKLOG = 'Active Backlog';
const IN_WORKSHOP_SECTION = 'In Workshop';
const REPAIR_COMPLETED = 'Repair Completed';
/** Backlog bands a REPORTED / TOWED case must leave (they mean "in" or "done"). */
const NOT_PRE_WORKSHOP = new Set([IN_WORKSHOP_SECTION, 'REPAIR DONE PENDING FOR BILLING']);

/** Legacy `section` value to write for a status, given the case's current band. */
export function sectionForStatus(status: AccidentStatus, currentSection: string | null): string {
  const current = currentSection ?? ACTIVE_BACKLOG;
  const register = registerOfSection(current);
  if (status === 'CLOSED') return register === 'REPAIR_DONE' ? current : REPAIR_COMPLETED;
  if (status === 'REPORTED' || status === 'TOWED') {
    return register === 'BACKLOG' && !NOT_PRE_WORKSHOP.has(current) ? current : ACTIVE_BACKLOG;
  }
  return IN_WORKSHOP_SECTION;
}

/** Display status for a legacy row (status NULL). */
export function statusFromSection(section: string | null): AccidentStatus {
  if (registerOfSection(section) === 'REPAIR_DONE') return 'CLOSED';
  return section === IN_WORKSHOP_SECTION ? 'IN_WORKSHOP' : 'REPORTED';
}

export function effectiveStatus(row: { status: string | null; section: string | null }): AccidentStatus {
  return isAccidentStatus(row.status) ? row.status : statusFromSection(row.section);
}

/** fc_accident_cases date columns a transition stamps (keep-first) or clears. */
export type StampColumn = 'date_in_workshop' | 'cleared_at' | 'repair_done_at' | 'billed_at' | 'mx_closed_at';

export function statusStamps(from: AccidentStatus, to: AccidentStatus): { set: StampColumn[]; clear: StampColumn[] } {
  if (from === 'CLOSED') return { set: [], clear: ['cleared_at', 'repair_done_at', 'billed_at', 'mx_closed_at'] };
  if (to === 'IN_WORKSHOP') return { set: ['date_in_workshop'], clear: [] };
  if (to === 'CLOSED') return { set: ['cleared_at', 'repair_done_at'], clear: [] };
  return { set: [], clear: [] };
}

export const SEVERITIES = ['MINOR', 'MAJOR'] as const;
export type AccidentSeverity = (typeof SEVERITIES)[number];

export const COVERAGES = ['COMPREHENSIVE', 'TPFT', 'TP'] as const;
export const CLAIMING = ['OWN', 'THIRD_PARTY', 'RECORD_ONLY'] as const;
export const CLAIM_STATUSES = ['NOT_FILED', 'SUBMITTED', 'SURVEYED', 'APPROVED', 'DISPUTED', 'REJECTED', 'SETTLED'] as const;
export const CLAIM_OUTCOMES = ['OD', 'TP', 'SPLIT', 'NONE'] as const;

export const COST_TYPES = ['REPAIR', 'TOWING', 'WINDSCREEN', 'EXCESS', 'CASH', 'PRIVATE_SETTLEMENT', 'OTHER'] as const;
export const COST_CLAIM_TYPES = ['OD', 'TP', 'CASH', 'PRIVATE', 'WINDSCREEN'] as const;
export const COST_PAYERS = ['INSURER', 'CUSTOMER', 'GOLDBELL', 'THIRD_PARTY'] as const;
export type CostType = (typeof COST_TYPES)[number];
export type CostClaimType = (typeof COST_CLAIM_TYPES)[number];
export type CostPayer = (typeof COST_PAYERS)[number];

export const EVENT_KINDS = ['STATUS', 'FIELD', 'COST', 'REPORT', 'NRIC_REVEAL', 'BOOKING_OVERRIDE', 'ATTACHMENT'] as const;
export type AccidentEventKind = (typeof EVENT_KINDS)[number];

export const REPORT_STATUSES = ['DRAFT', 'SIGNED', 'VOID'] as const;
export type ReportStatus = (typeof REPORT_STATUSES)[number];

/** Page-2 checklist slots of the SAS. */
export const ATTACHMENT_KINDS = ['PHOTO', 'IC_DL', 'COMPANY_STAMP', 'INSURANCE_CERT', 'POLICE_REPORT', 'VIDEO_LINK', 'OTHER'] as const;
export type AttachmentKind = (typeof ATTACHMENT_KINDS)[number];

/**
 * Checklist files that show a clear NRIC (IC / DL copies, police reports,
 * insurance certificates, the company stamp page). Staff need
 * accidents:reveal-nric to open them and every open is audited; on the phone
 * they are readable only while the statement is a draft. Damage photos, the
 * sketch, OTHER and video links stay at module view.
 */
export const NRIC_DOCUMENT_KINDS: ReadonlySet<AttachmentKind> = new Set(['IC_DL', 'POLICE_REPORT', 'INSURANCE_CERT', 'COMPANY_STAMP']);

export const SIGNATURE_ROLES = ['DRIVER', 'POLICYHOLDER', 'WITNESS'] as const;
export type SignatureRole = (typeof SIGNATURE_ROLES)[number];
