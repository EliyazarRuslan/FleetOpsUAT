/**
 * Legacy section → incident status (spec 2026-10-23 §11 M3). The Backlog /
 * Repair Done registers, the Fleet Accidents tab and the workshop completion
 * hook still move a case by writing `section`; for an incident case (status
 * NOT NULL) this is the status that write implies. It keeps the finer stage
 * when the band still agrees with it (TOWED stays TOWED in a Backlog band,
 * QC stays QC "In Workshop"), so a no-op band edit never regresses a case.
 *
 * QC-max rule: a register move into a "repaired" band (Repair Done register
 * or "Repair done — pending billing") takes an open case at most to QC. Only
 * "Repaired & cleared" (accidents:set-status) or the register's CLOSE_MX
 * action by a set-status holder (`allowClose`) closes it — CLOSED is the
 * booking-hold clear point. A closed case re-saved into a repaired band stays
 * closed.
 */
import { registerOfSection } from '@/lib/accidentCases';
import type { AccidentStatus } from './vocabulary';

const IN_WORKSHOP_SECTION = 'In Workshop';
const PENDING_BILLING_SECTION = 'REPAIR DONE PENDING FOR BILLING';
const WORKSHOP_STAGES: ReadonlySet<AccidentStatus> = new Set(['IN_WORKSHOP', 'UNDER_REPAIR', 'QC']);
const PRE_WORKSHOP_STAGES: ReadonlySet<AccidentStatus> = new Set(['REPORTED', 'TOWED']);

/** A band that says the repair is done (the Repair Done register, or pending billing). */
export function isRepairedSection(section: string | null): boolean {
  return section !== null && (registerOfSection(section) === 'REPAIR_DONE' || section === PENDING_BILLING_SECTION);
}

/** Status an incident case should have after a legacy path writes `section`. */
export function statusForSection(current: AccidentStatus, section: string, opts: { allowClose?: boolean } = {}): AccidentStatus {
  if (isRepairedSection(section)) return current === 'CLOSED' || opts.allowClose ? 'CLOSED' : 'QC';
  if (section === IN_WORKSHOP_SECTION) return WORKSHOP_STAGES.has(current) ? current : 'IN_WORKSHOP';
  return PRE_WORKSHOP_STAGES.has(current) ? current : 'REPORTED';
}
