/**
 * Browser side of the pre-open delivery guard: turn a 409 PREOPEN_REQUIRED
 * response into a typed error the screens can catch, and add the override to a
 * retried body. Mirrors src/lib/accidents/holdClient.ts.
 */
import { PREOPEN_KINDS, parsePreopenConflict, preopenHeadline, type PreopenConflict, type PreopenKind } from './guard';
import { CHECK_STATUSES, PREOPEN_REQUIRED_CODE, type CheckStatus } from './types';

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

const oneOf = <T extends string>(list: readonly T[], v: unknown): v is T =>
  typeof v === 'string' && (list as readonly string[]).includes(v);

const text = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);

/**
 * /m: the inline notice for a warn-mode hand-out or Delivered, read from the
 * success payload's `preOpenWarning` (inside `data`, which is what
 * mobileApi.post returns). Null when there is none or it is malformed — so a
 * flag-off response never shows anything.
 */
export function mobilePreOpenWarning(data: unknown): string | null {
  const w = (data as { preOpenWarning?: unknown } | null | undefined)?.preOpenWarning;
  if (!w || typeof w !== 'object') return null;
  const s = w as Record<string, unknown>;
  const plate = text(s.plate);
  if (!plate || !oneOf<PreopenKind>(PREOPEN_KINDS, s.kind)) return null;
  const headline = preopenHeadline({
    plate,
    kind: s.kind,
    checkId: text(s.checkId),
    ref: text(s.ref),
    status: oneOf<CheckStatus>(CHECK_STATUSES, s.status) ? s.status : null,
  });
  return `${headline}. Handed over without QC sign-off — the office has been told.`;
}
