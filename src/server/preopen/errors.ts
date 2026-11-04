// Typed failures of the pre-open store. Routes map `status` straight to the
// HTTP answer and `code` into the body (same shape as the damage billing and
// accident stores).

export type PreopenErrorCode =
  | 'NOT_READY'
  | 'NOT_FOUND'
  | 'INVALID'
  | 'CONFLICT'
  | 'BAD_STATUS'
  | 'SELF_VERIFY'
  | 'WORKSHOP_ACTIVE'
  | 'NOT_ON_REGISTER'
  | 'SEQUENCE_EXHAUSTED'
  | 'BUSY';

export type PreopenErrorStatus = 400 | 404 | 409 | 503;

const STATUS: Record<PreopenErrorCode, PreopenErrorStatus> = {
  // Schema missing: the surface does not exist yet.
  NOT_READY: 404,
  NOT_FOUND: 404,
  INVALID: 400,
  // Optimistic concurrency: someone saved since the client loaded it.
  CONFLICT: 409,
  BAD_STATUS: 409,
  // Owner decision Q5 (separation of duties): the doer of an action may not
  // verify it. No role bypasses this, super_admin included.
  SELF_VERIFY: 409,
  // Preconditions the office can fix: an active workshop job, the vehicle
  // missing from the availability register.
  WORKSHOP_ACTIVE: 409,
  NOT_ON_REGISTER: 409,
  // The yearly POC counter hit its CHECK ceiling.
  SEQUENCE_EXHAUSTED: 409,
  // Lock contention (deadlock victim / lock timeout): the client retries.
  BUSY: 503,
};

export interface PreopenIssue {
  path: string;
  message: string;
}

export class PreopenError extends Error {
  readonly status: PreopenErrorStatus;
  readonly code: PreopenErrorCode;
  readonly issues?: PreopenIssue[];
  /** Safe, client-facing extras merged into the error body (e.g. the active workshop job id). */
  readonly extra?: Record<string, string | number | null>;

  constructor(
    code: PreopenErrorCode,
    message: string,
    issues?: PreopenIssue[],
    extra?: Record<string, string | number | null>,
  ) {
    super(message);
    this.name = 'PreopenError';
    this.code = code;
    this.status = STATUS[code];
    this.issues = issues;
    this.extra = extra;
  }
}

export const conflict = (): PreopenError =>
  new PreopenError('CONFLICT', 'Someone else changed this pre-open check — reload it and try again');
