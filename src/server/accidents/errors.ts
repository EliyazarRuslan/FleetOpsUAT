// Typed failures of the accident store. Routes map `status` straight to the
// HTTP answer and `code` into the body (same shape as the condition store).

export type AccidentErrorCode =
  | 'NOT_FOUND'
  | 'INVALID'
  | 'BAD_TRANSITION'
  | 'LEGACY_CASE'
  | 'NOT_DRAFT'
  | 'CONFLICT'
  | 'SEQUENCE_EXHAUSTED'
  | 'BUSY'
  | 'SCHEMA';

export type AccidentErrorStatus = 400 | 404 | 409 | 503;

const STATUS: Record<AccidentErrorCode, AccidentErrorStatus> = {
  NOT_FOUND: 404,
  INVALID: 400,
  BAD_TRANSITION: 409,
  LEGACY_CASE: 409,
  NOT_DRAFT: 409,
  CONFLICT: 409,
  SEQUENCE_EXHAUSTED: 409,
  BUSY: 503,
  SCHEMA: 503,
};

export interface AccidentIssue {
  path: string;
  message: string;
}

export class AccidentError extends Error {
  readonly status: AccidentErrorStatus;
  readonly code: AccidentErrorCode;
  /** Field-level problems (strict SAS validation at signing). */
  readonly issues?: AccidentIssue[];

  constructor(code: AccidentErrorCode, message: string, issues?: AccidentIssue[]) {
    super(message);
    this.name = 'AccidentError';
    this.code = code;
    this.status = STATUS[code];
    this.issues = issues;
  }
}
