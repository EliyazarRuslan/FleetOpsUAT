import { HOLD_REASON, type HoldCode } from './types';

/** The job cannot be synced until a person (or the data) changes; not retried on a timer. */
export class HeldError extends Error {
  readonly code: HoldCode;

  constructor(code: HoldCode, message: string = HOLD_REASON[code]) {
    super(message);
    this.name = 'HeldError';
    this.code = code;
  }
}

/** Maximo or the network failed in a way worth retrying. */
export class TransientError extends Error {
  constructor(message?: string) {
    super(message);
    this.name = 'TransientError';
  }
}

/** Maximo refused the request; retrying the same request will not help. */
export class RejectedError extends Error {
  constructor(message?: string) {
    super(message);
    this.name = 'RejectedError';
  }
}
