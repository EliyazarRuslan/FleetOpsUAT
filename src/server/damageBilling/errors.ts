// Typed failures of the damage assessment store. Routes map `status` straight
// to the HTTP answer and `code` into the body (same shape as the accident store).

export type DamageBillingErrorCode =
  | 'NOT_FOUND'
  | 'NOT_READY'
  | 'INVALID'
  | 'NOT_ASSESSABLE'
  | 'CONFLICT'
  | 'BAD_STATUS'
  | 'PRICE_NEEDED'
  | 'SEQUENCE_EXHAUSTED'
  | 'BUSY'
  | 'NOT_SIGNED'
  | 'NO_CUSTOMER'
  | 'PDF_MISSING'
  | 'NOT_ON_REGISTER'
  | 'WORKSHOP_ACTIVE'
  | 'SEND_NOT_RECORDED'
  | 'COARSE_MARKS_UNASSIGNED'
  | 'CHARGE_STATE'
  | 'SEND_IN_PROGRESS';

export type DamageBillingErrorStatus = 400 | 404 | 409 | 500 | 503;

const STATUS: Record<DamageBillingErrorCode, DamageBillingErrorStatus> = {
  NOT_FOUND: 404,
  // Schema missing: the surface does not exist yet.
  NOT_READY: 404,
  INVALID: 400,
  NOT_ASSESSABLE: 409,
  // Optimistic concurrency: someone saved since the client loaded it.
  CONFLICT: 409,
  BAD_STATUS: 409,
  PRICE_NEEDED: 409,
  SEQUENCE_EXHAUSTED: 409,
  BUSY: 503,
  // M4 settle: preconditions the CCE can fix (sign first, customer on the
  // agreement, vehicle on the availability register, an active workshop job).
  NOT_SIGNED: 409,
  NO_CUSTOMER: 409,
  PDF_MISSING: 409,
  NOT_ON_REGISTER: 409,
  WORKSHOP_ACTIVE: 409,
  // The email went out but the status flip + charge did not commit: retry
  // is safe (the charge is guarded on charge_id and created once).
  SEND_NOT_RECORDED: 500,
  // M5: a broad mark has no panel yet (it would go unbilled); the linked
  // customer charge cannot move with the outcome (e.g. PAID); another send
  // holds the claim (or the email went and the commit is pending).
  COARSE_MARKS_UNASSIGNED: 409,
  CHARGE_STATE: 409,
  SEND_IN_PROGRESS: 409,
};

export interface DamageBillingIssue {
  path: string;
  message: string;
}

export class DamageBillingError extends Error {
  readonly status: DamageBillingErrorStatus;
  readonly code: DamageBillingErrorCode;
  readonly issues?: DamageBillingIssue[];
  /** Safe, client-facing extras merged into the error body (e.g. the active workshop job id). */
  readonly extra?: Record<string, string | number | null>;

  constructor(code: DamageBillingErrorCode, message: string, issues?: DamageBillingIssue[], extra?: Record<string, string | number | null>) {
    super(message);
    this.name = 'DamageBillingError';
    this.code = code;
    this.status = STATUS[code];
    this.issues = issues;
    this.extra = extra;
  }
}

export const conflict = (): DamageBillingError =>
  new DamageBillingError('CONFLICT', 'Someone else changed this assessment — reload it and try again');
