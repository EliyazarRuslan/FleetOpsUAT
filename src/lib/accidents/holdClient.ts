/**
 * Browser side of the booking guard: turn a 409 ACCIDENT_HOLD response into a
 * typed error the screens can catch, and add the override to a retried body.
 */
import { ACCIDENT_HOLD_CODE, parseHoldConflict, type HoldConflict } from './bookingHold';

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

/**
 * /m: the server's block message when a mobile call was refused by the
 * accident booking guard (MobileApiError with code ACCIDENT_HOLD), else null.
 * Duck-typed so this module stays free of the mobile client.
 */
export function mobileHoldBlock(error: unknown): string | null {
  if (!(error instanceof Error)) return null;
  return (error as Error & { code?: unknown }).code === ACCIDENT_HOLD_CODE ? error.message : null;
}
