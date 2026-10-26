// Typed failures of the condition store. Routes map `status` straight to the
// HTTP answer and `code` into the body so the offline queue can branch on it
// (e.g. adopt `existingId` on ID_CONFLICT, set aside on SECTION_LOCKED).

export type ConditionErrorCode =
  | 'NOT_FOUND'
  | 'NOT_DRAFT'
  | 'SECTION_LOCKED'
  | 'NO_CONDITION'
  | 'ID_CONFLICT'
  | 'BUSY'
  | 'SCHEMA'
  | 'INVALID'
  | 'LIMIT'
  /** A photo names the caller's condition / mark before its autosave has landed — retry shortly. */
  | 'PENDING';

export type ConditionErrorStatus = 400 | 404 | 409 | 503;

const STATUS: Record<ConditionErrorCode, ConditionErrorStatus> = {
  NOT_FOUND: 404,
  NOT_DRAFT: 409,
  SECTION_LOCKED: 409,
  NO_CONDITION: 400,
  ID_CONFLICT: 409,
  BUSY: 503,
  SCHEMA: 503,
  INVALID: 400,
  LIMIT: 409,
  PENDING: 503,
};

export class ConditionError extends Error {
  readonly status: ConditionErrorStatus;
  readonly code: ConditionErrorCode;
  /** ID_CONFLICT on the (voucher, section) row: the server id the client must adopt. */
  readonly existingId?: string;

  constructor(code: ConditionErrorCode, message: string, opts: { existingId?: string } = {}) {
    super(message);
    this.name = 'ConditionError';
    this.code = code;
    this.status = STATUS[code];
    if (opts.existingId !== undefined) this.existingId = opts.existingId;
  }
}

export const MSG = {
  notFound: 'Voucher or condition not found',
  notDraft: 'Voucher is no longer a draft',
  locked: 'This section is locked because it has been signed',
  noCondition: 'This section has no vehicle condition',
  idConflict: 'Condition or mark id already belongs to another record',
  busy: 'The voucher is being updated elsewhere — try again',
  schema: 'Vehicle condition is not available yet',
  badUrl: 'Photo URL must be an /uploads/ path',
  badBaseline: 'Baseline must be a locked condition of the same vehicle, and baseline marks must belong to it',
  owner: 'A mobile user is required',
  pending: 'The vehicle condition has not synced yet — the photo will retry',
  badAngle: 'A walk-around photo needs a known angle and no mark',
} as const;
