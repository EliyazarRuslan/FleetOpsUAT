/**
 * Browser side of the booking guard: turn a 409 ACCIDENT_HOLD response into a
 * typed error the screens can catch, and add the override to a retried body.
 */
import { parseHoldConflict, type HoldConflict } from './bookingHold';

export class AccidentHoldError extends Error {
  readonly conflict: HoldConflict;

  constructor(conflict: HoldConflict) {
    super(conflict.message);
    this.name = 'AccidentHoldError';
    this.conflict = conflict;
  }
}

/** Throw AccidentHoldError when `res` / `body` is a booking-guard 409. */
export function throwIfHoldConflict(res: Pick<Response, 'status'>, body: unknown): void {
  const conflict = parseHoldConflict(res.status, body);
  if (conflict) throw new AccidentHoldError(conflict);
}

/** Body fields for a retry after a manager gave an override reason. */
export function holdOverrideFields(reason: string | null | undefined): { accidentHoldOverride?: { reason: string } } {
  return reason ? { accidentHoldOverride: { reason } } : {};
}
