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
  | 'BUSY';

export type DamageBillingErrorStatus = 400 | 404 | 409 | 503;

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
};

export interface DamageBillingIssue {
  path: string;
  message: string;
}

export class DamageBillingError extends Error {
  readonly status: DamageBillingErrorStatus;
  readonly code: DamageBillingErrorCode;
  readonly issues?: DamageBillingIssue[];

  constructor(code: DamageBillingErrorCode, message: string, issues?: DamageBillingIssue[]) {
    super(message);
    this.name = 'DamageBillingError';
    this.code = code;
    this.status = STATUS[code];
    this.issues = issues;
  }
}

export const conflict = (): DamageBillingError =>
  new DamageBillingError('CONFLICT', 'Someone else changed this assessment — reload it and try again');
