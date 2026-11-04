/**
 * Pre-open delivery guard rules (spec 2026-11-02 §7). Pure: shared by the server
 * guard (src/server/preopen/guard.ts) and the UI that explains a block.
 *
 * Valid = the plate's latest check is QC_PASSED, not consumed, not lapsed, and no
 * rental handover or return has been seen since the sign-off (defence in depth,
 * computed server-side as `usedSincePass`). One sign-off covers one handover (E1);
 * a check consumed by the very same Command Center job (`job:<id>`) still reads
 * as clear for that job only (job-keyed handover, open question 12) — and only
 * while the plate has not come back since the consumption (owner decision Q1:
 * any physical return ends the pass, so a stale job key cannot re-open it).
 */
import { z } from 'zod';
import { isConsumable } from './lifecycle';
import {
  CHECK_STATUSES, PREOPEN_OVERRIDE_MAX, PREOPEN_OVERRIDE_MIN, PREOPEN_REQUIRED_CODE, type CheckStatus,
} from './types';

export const PREOPEN_KINDS = ['MISSING', 'VALID', 'SAME_HANDOVER', 'USED', 'LAPSED', 'NOT_PASSED'] as const;
export type PreopenKind = (typeof PREOPEN_KINDS)[number];

type Timestamp = Date | string | null | undefined;

/** The plate's latest check as the server guard reads it (one row, newest submitted_at). */
export interface PreopenLatest {
  id: string;
  refNo: string | null;
  status: CheckStatus;
  consumedAt: Timestamp;
  lapsedAt: Timestamp;
  consumedRef: string | null;
  /**
   * A CHECK_OUT / EXCHANGE_OUT / CHECK_IN / EXCHANGE_IN / PICKUP rental event for the plate after qc_signed_at
   * (owner decision Q1), or a CHECK_OUT / EXCHANGE_OUT after the inspection (submitted_at): handed out mid-prep.
   */
  usedSincePass: boolean;
  /** A CHECK_IN / EXCHANGE_IN / PICKUP rental event for the plate after consumed_at. Absent = false. */
  returnedSinceConsume?: boolean;
}

export interface PreopenState {
  plate: string;
  kind: PreopenKind;
  checkId: string | null;
  ref: string | null;
  status: CheckStatus | null;
}

const isCheckStatus = (v: unknown): v is CheckStatus =>
  typeof v === 'string' && (CHECK_STATUSES as readonly string[]).includes(v);

const isPreopenKind = (v: unknown): v is PreopenKind =>
  typeof v === 'string' && (PREOPEN_KINDS as readonly string[]).includes(v);

function kindOf(latest: PreopenLatest, handoverRef: string | null): PreopenKind {
  switch (latest.status) {
    case 'QC_PASSED':
      return isConsumable(latest) && !latest.usedSincePass ? 'VALID' : 'USED';
    case 'CONSUMED':
      return handoverRef && latest.consumedRef === handoverRef && !latest.returnedSinceConsume ? 'SAME_HANDOVER' : 'USED';
    case 'LAPSED':
      return 'LAPSED';
    default:
      return 'NOT_PASSED';
  }
}

/** Classify the plate's latest check. `handoverRef` is a verified `job:<id>` or null. */
export function classifyPreopen(
  plate: string,
  latest: PreopenLatest | null,
  handoverRef?: string | null,
): PreopenState {
  if (!latest) return { plate, kind: 'MISSING', checkId: null, ref: null, status: null };
  return {
    plate,
    kind: kindOf(latest, handoverRef || null),
    checkId: latest.id,
    ref: latest.refNo ?? null,
    status: isCheckStatus(latest.status) ? latest.status : null,
  };
}

/** VALID and SAME_HANDOVER let the handover through without a warning or block. */
export function isPreopenClear(kind: PreopenKind): boolean {
  return kind === 'VALID' || kind === 'SAME_HANDOVER';
}

/** `preOpenOverride` in a booking body. */
export const preopenOverrideSchema = z.strictObject({
  reason: z.string().trim()
    .min(PREOPEN_OVERRIDE_MIN, `Give a reason of at least ${PREOPEN_OVERRIDE_MIN} characters`)
    .max(PREOPEN_OVERRIDE_MAX),
});
export type PreopenOverride = z.infer<typeof preopenOverrideSchema>;

/* ── Client helpers ─────────────────────────────────────────────────────── */

/** Same wording as the /pre-open page's status badges. */
export const PREOPEN_STATUS_LABEL: Readonly<Record<CheckStatus, string>> = {
  SUBMITTED: 'Submitted',
  IN_PREP: 'In prep',
  READY_FOR_QC: 'Ready for QC',
  QC_PASSED: 'Ready for delivery',
  QC_FAILED: 'QC failed',
  LAPSED: 'Lapsed',
  CONSUMED: 'Handed over',
};

const refPart = (ref: string | null): string => (ref ? ` ${ref}` : '');

export function preopenHeadline(state: PreopenState): string {
  const { plate, ref } = state;
  switch (state.kind) {
    case 'MISSING':
      return `${plate} has no pre-open check`;
    case 'USED':
      return `${plate} pre-open was already used for a handover`;
    case 'LAPSED':
      return `${plate} pre-open${refPart(ref)} has lapsed — the vehicle came back since QC`;
    case 'VALID':
    case 'SAME_HANDOVER':
      return `${plate} pre-open${refPart(ref)} is QC-passed`;
    default:
      return state.status
        ? `${plate} pre-open${refPart(ref)} is ${PREOPEN_STATUS_LABEL[state.status]} — not QC-passed`
        : `${plate} pre-open${refPart(ref)} is not QC-passed`;
  }
}

export interface PreopenConflict {
  state: PreopenState;
  canOverride: boolean;
  message: string;
}

const str = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);

/** A 409 PREOPEN_REQUIRED response body → the state it reports; anything else → null. */
export function parsePreopenConflict(status: number, body: unknown): PreopenConflict | null {
  if (status !== 409 || !body || typeof body !== 'object') return null;
  const b = body as Record<string, unknown>;
  if (b.code !== PREOPEN_REQUIRED_CODE) return null;
  return {
    state: {
      plate: str(b.plate) ?? '',
      kind: isPreopenKind(b.kind) ? b.kind : 'NOT_PASSED',
      checkId: str(b.checkId),
      ref: str(b.ref),
      status: isCheckStatus(b.status) ? b.status : null,
    },
    canOverride: b.canOverride === true,
    message: str(b.error) ?? 'This vehicle has not passed pre-open QC',
  };
}
