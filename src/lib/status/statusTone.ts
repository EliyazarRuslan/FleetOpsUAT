/**
 * The one status → tone mapping for FleetOps.
 *
 * Five tones only:
 *   neutral (grey)   reserved / parked / not set up — no action implied
 *   info    (blue)   in use or in progress
 *   success (green)  done / available
 *   warning (amber)  pending / needs attention soon
 *   danger  (red)    overdue / failed / leaving the fleet
 *
 * Exact vocabulary (vehicle availability, replacement pool, maintenance) is
 * listed first; anything else falls back to keyword matching. Keep Workshop
 * and Reserved on different tones — operators read them side by side.
 */

export type StatusToneName = 'success' | 'warning' | 'danger' | 'info' | 'neutral';

const EXACT: Record<string, StatusToneName> = {
  // vehicle availability + replacement pool
  AVAILABLE: 'success',
  WORKSHOP: 'warning',
  RESERVED: 'neutral',
  'RESERVED FOR REPLACEMENT': 'neutral',
  'RESERVED FOR SHORT TERM': 'neutral',
  'RESERVED FOR LONG TERM': 'neutral',
  'RESERVED FOR CONSIGNMENT': 'neutral',
  'RESERVED FOR DISPOSAL': 'danger',
  REPLACEMENT: 'info',
  'SHORT TERM': 'info',
  'AIG SHORT TERM': 'info',
  'LONG TERM': 'info',
  LT: 'info',
  'C&C LOU': 'info',
  INTERIM: 'info',
  'TEST DRIVE': 'info',
  'PENDING CLOSE RENTAL': 'warning',
  'PENDING QC': 'warning',
  'PENDING REPAIR': 'warning',
  'CONFIRMED TO DISPOSE': 'danger',
  'PENDING DEALER COLLECTION': 'danger',
  'LAID UP': 'danger',
  REPO: 'danger',
  'LT STANDBY': 'neutral',
  LIMO: 'neutral',
  'SAFE KEEP': 'neutral',
  STAFF: 'neutral',
  // planner / runner lifecycle
  'READY RETURN': 'warning',
  'PICKED UP': 'info',
  STARTED: 'info',
  COLLECTED: 'info',
  SAFEKEEPING: 'neutral',
  // rental movements
  'RENTED OUT': 'info',
  RETURNED: 'success',
  // maintenance + data quality
  OVERDUE: 'danger',
  'DUE SOON': 'warning',
  'NEEDS DATA': 'warning',
  'MILEAGE UPDATE NEEDED': 'warning',
  'NOT CONFIGURED': 'neutral',
  'NOT SET UP': 'neutral',
  SERVICING: 'info',
  'CHECK IN': 'info',
  'REPAIR NOT DONE': 'danger',
  // Preventive maintenance due state
  'NOT DUE': 'success',
  DUE: 'warning',
  // Claim / inspection review states
  SUBMITTED: 'info',
  REVIEWED: 'info',
  DISPUTED: 'danger',
  BILLED: 'success',
  // Severity levels (AI anomalies, urgency)
  MEDIUM: 'warning',
  LOW: 'info',
  // Workflow step + history actions (My Approvals)
  APPROVAL: 'warning',
  APPROVE: 'success',
  REJECT: 'danger',
  CANCEL: 'danger',
  ESCALATE: 'warning',
  START: 'info',
  REASSIGN: 'info',
};

/** Whole-token keywords. Longer phrases win ("NOT READY" before "READY"). */
const KEYWORDS: ReadonlyArray<readonly [string, StatusToneName]> = [
  ['APPROVED', 'success'], ['COMPLETED', 'success'], ['DELIVERED', 'success'], ['READY', 'success'],
  ['WON', 'success'], ['ACTIVE', 'success'], ['PAID', 'success'], ['RESOLVED', 'success'], ['DONE', 'success'],
  ['RECOVERED', 'success'], ['REDEEMED', 'success'], ['HIRED OUT', 'success'],
  ['DRAFT', 'info'], ['OPEN', 'info'], ['NEW', 'info'], ['IN PROGRESS', 'info'], ['EN ROUTE', 'info'],
  ['ON SITE', 'info'], ['ONSITE', 'info'], ['ONGOING', 'info'], ['ASSIGNED', 'info'], ['CONFIRMED', 'info'],
  ['SENT', 'info'], ['SCHEDULED', 'info'], ['CHECK IN', 'info'], ['IN SERVICE', 'info'], ['BOOKED', 'info'],
  ['EMPLOYEE', 'info'], ['DRIVER', 'info'], ['SELF DRIVE', 'info'], ['NORMAL', 'info'],
  ['PENDING', 'warning'], ['AWAITING', 'warning'], ['FI APPROVED', 'warning'], ['TO START', 'warning'],
  ['REPORTED', 'warning'], ['DISPATCHED', 'warning'], ['ADDITIONAL QUOTE', 'warning'], ['IDLE', 'warning'],
  ['FREELANCE', 'warning'], ['WORKSHOP STAFF', 'warning'], ['HIGH', 'warning'], ['DUE SOON', 'warning'],
  ['RESERVED', 'neutral'],
  ['REJECTED', 'danger'], ['CANCELLED', 'danger'], ['CANCELED', 'danger'], ['REVOKED', 'danger'],
  ['LOST', 'danger'], ['TERMINATED', 'danger'], ['EXPIRED', 'danger'], ['FAILED', 'danger'], ['ISSUE', 'danger'],
  ['NOT READY', 'danger'], ['NOT DONE', 'danger'], ['MISSED', 'danger'], ['TOW', 'danger'],
  ['CRITICAL', 'danger'], ['OVERDUE', 'danger'],
];

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const PATTERNS = [...KEYWORDS]
  .sort((a, b) => b[0].length - a[0].length)
  .map(([keyword, tone]) => [new RegExp(`(^| )${escapeRegExp(keyword)}( |$)`), tone] as const);

/** "pending_qc " → "PENDING QC". */
export function normalizeStatus(status: string): string {
  return status.trim().replace(/[_\s]+/g, ' ').toUpperCase();
}

export function statusTone(status: string | null | undefined): StatusToneName {
  if (!status) return 'neutral';
  const key = normalizeStatus(status);
  if (EXACT[key]) return EXACT[key];
  return PATTERNS.find(([pattern]) => pattern.test(key))?.[1] ?? 'neutral';
}

/** Tokens that stay upper-case inside a sentence-cased label. */
const ACRONYMS = new Set(['CCE', 'QC', 'FI', 'PH', 'SRT', 'CCR', 'LTA', 'LT', 'MX', 'PIC', 'EV', 'WO', 'AIG', 'LOU', 'C&C', 'OK', 'ID', 'SGD', 'NA', 'N/A']);

/** Labels that read better than the stored code. */
const LABELS: Record<string, string> = {
  'READY RETURN': 'Ready to return',
  APPROVAL: 'Awaiting approval',
  APPROVE: 'Approved',
  REJECT: 'Rejected',
  CANCEL: 'Cancelled',
  ESCALATE: 'Escalated',
  START: 'Started',
  REASSIGN: 'Reassigned',
};

/** Sentence case with acronyms kept: "PENDING_CCE" → "Pending CCE", "Short Term" → "Short term". */
export function statusLabel(status: string): string {
  const spaced = status.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z])([A-Z][a-z])/g, '$1 $2');
  return statusLabelLegacy(spaced);
}

/** Printed vouchers retain the original word boundaries. */
export function statusLabelLegacy(status: string): string {
  const special = LABELS[normalizeStatus(status)];
  if (special) return special;
  const words = status.trim().replace(/[_\s]+/g, ' ').split(' ');
  return words
    .map((word, i) => {
      const upper = word.toUpperCase();
      if (ACRONYMS.has(upper)) return upper;
      const lower = word.toLowerCase();
      return i === 0 ? lower.charAt(0).toUpperCase() + lower.slice(1) : lower;
    })
    .join(' ');
}
