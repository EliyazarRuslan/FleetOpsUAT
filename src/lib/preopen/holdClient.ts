/**
 * Browser side of the pre-open delivery guard: turn a 409 PREOPEN_REQUIRED
 * response into a typed error the screens can catch, and add the override to a
 * retried body. Mirrors src/lib/accidents/holdClient.ts.
 */
import { parsePreopenConflict, type PreopenConflict } from './guard';
import { PREOPEN_REQUIRED_CODE } from './types';

export class PreOpenRequiredError extends Error {
  readonly conflict: PreopenConflict;

  constructor(conflict: PreopenConflict) {
    super(conflict.message);
    this.name = 'PreOpenRequiredError';
    this.conflict = conflict;
  }
}

/** Throw PreOpenRequiredError when `res` / `body` is a pre-open guard 409. */
export function throwIfPreOpenRequired(res: Pick<Response, 'status'>, body: unknown): void {
  const conflict = parsePreopenConflict(res.status, body);
  if (conflict) throw new PreOpenRequiredError(conflict);
}

/** Body fields for a retry after a manager gave an override reason. */
export function preOpenOverrideFields(reason: string | null | undefined): { preOpenOverride?: { reason: string } } {
  return reason ? { preOpenOverride: { reason } } : {};
}

/**
 * /m: the server's block message when a mobile call was refused by the
 * pre-open guard (MobileApiError with code PREOPEN_REQUIRED), else null.
 * Duck-typed so this module stays free of the mobile client.
 */
export function mobilePreOpenBlock(error: unknown): string | null {
  if (!(error instanceof Error)) return null;
  return (error as Error & { code?: unknown }).code === PREOPEN_REQUIRED_CODE ? error.message : null;
}
