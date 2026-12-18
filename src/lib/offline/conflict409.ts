/**
 * What a replayed 409 means for a queued item (queue.ts `flushQueue`; mirrored
 * by hand in public/sw-replay.js — keep the two in step).
 *
 *  - `retry`     the server is waiting on something still in the queue
 *                (SIGNATURE_PENDING: the signature PNG, or the signs a queued
 *                generate needs) — transient, back off and try again; never
 *                set aside, never dropped.
 *  - `wait`      STAGE_INCOMPLETE on a queued voucher sign while a queued write
 *                that can still supply the missing answers / readings (the
 *                voucher's draft or a condition save on it) is pending and
 *                not set aside — treated like a 5xx: kept, backed off, no
 *                retry budget spent. Likewise SIGNATURES_MISSING on a queued
 *                Submit while any voucher sign is still queued and not set
 *                aside (it can still land). Every other item is classified as before.
 *                Ruled: a stuck, unrelated voucher sign (another job's) also
 *                holds such a Submit waiting, until that sign lands or is set aside.
 *  - `adopt`     ID_CONFLICT with `existingId` on an `adoptExistingIdOnce`
 *                item: rewrite `body.id` to the server's id and retry.
 *  - `set-aside` an optimistic-concurrency conflict (`conflictOn409` items):
 *                park as failed for /m/sync with a readable reason.
 *  - `drop`      today's meaning for every other item: server-side dedupe.
 *
 * Reads the body from a clone, so the caller can still read the original.
 */
import { STAGE_INCOMPLETE_CODE } from '@/lib/vehicleVouchers/stages';
import { FORM_RETIRED_CODE, FORM_RETIRED_MESSAGE, OPEN_VOUCHER_UNSIGNED_CODE } from '@/lib/vehicleVouchers/retired';
import type { QueuedItem } from './queue';

/** 409 codes that mean "not yet" rather than "no". */
export const RETRYABLE_409_CODES: ReadonlySet<string> = new Set(['SIGNATURE_PENDING']);

/** The sync-screen line for a set-aside 409 — specific for a signed (locked) voucher leg. */
export const SECTION_LOCKED_QUEUE_MESSAGE = 'Not saved — that part of the voucher was signed and is locked';
export const GENERIC_CONFLICT_MESSAGE = 'Conflict — changed elsewhere';
/** A queued sign of a check-in leg the server refused for missing walk-around photos (damage billing). */
export const WALKAROUND_INCOMPLETE_QUEUE_MESSAGE = 'Not signed — walk-around photos are missing. Open the voucher, take them and sign again';

/** A queued sign the server refused because required answers in that stage are still blank. */
export const STAGE_INCOMPLETE_QUEUE_MESSAGE = 'Some answers in this stage are still missing — open the voucher, complete it and sign again';

/** A queued sign held back while the voucher's own draft / condition save is still syncing. */
export const STAGE_WAITING_QUEUE_MESSAGE = "Waiting for this voucher's answers and readings to sync";

/** Sign gates: the server refused a Submit because a voucher stage is unsigned (detailing-reports route). */
export const SIGNATURES_MISSING_CODE = 'SIGNATURES_MISSING';
/** A queued Submit held back while a voucher sign is still syncing. */
export const SIGNATURES_WAITING_QUEUE_MESSAGE = 'Waiting for the voucher signatures to sync';
/** A queued Submit refused for unsigned stages when the server sent no reason text. */
export const SIGNATURES_MISSING_QUEUE_MESSAGE = 'Not submitted — sign the voucher first';

/** Rental-agreement writes queued by the phone (agreementOfflineSign.ts). */
export const AGREEMENT_SIGN_KIND = 'agreement-sign';
export const AGREEMENT_UNABLE_KIND = 'agreement-unable';

/** Set-aside lines for a queued agreement sign / unable the server refused (agreement-signing routes). */
export const AGREEMENT_CONFLICT_MESSAGES: Readonly<Record<string, string>> = {
  AGREEMENT_SIGN_REPLACED: 'The office replaced the agreement after it was signed. Ask the customer to sign the new one.',
  AGREEMENT_SIGN_VOIDED: 'The office voided this agreement.',
  AGREEMENT_SIGN_ALREADY_SIGNED: 'This agreement was already signed on another phone.',
  AGREEMENT_SIGN_NOT_OPEN_RENTAL: 'This visit can no longer take the agreement signature.',
};
/** A queued agreement sign whose signature PNG never reached the server. */
export const AGREEMENT_SIGNATURE_LOST_MESSAGE = 'The signature image never uploaded. Open the agreement and sign again.';

/** The phone's line for an agreement refusal code, or null for a code it has no line for. */
export function agreementConflictMessage(code: string | undefined): string | null {
  return code && Object.prototype.hasOwnProperty.call(AGREEMENT_CONFLICT_MESSAGES, code) ? AGREEMENT_CONFLICT_MESSAGES[code] : null;
}

const SET_ASIDE_MESSAGE: Readonly<Record<string, string>> = {
  SECTION_LOCKED: SECTION_LOCKED_QUEUE_MESSAGE,
  [STAGE_INCOMPLETE_CODE]: STAGE_INCOMPLETE_QUEUE_MESSAGE,
  WALKAROUND_INCOMPLETE: WALKAROUND_INCOMPLETE_QUEUE_MESSAGE,
  [FORM_RETIRED_CODE]: FORM_RETIRED_MESSAGE,
  ...AGREEMENT_CONFLICT_MESSAGES,
};

export type Conflict409 =
  | { action: 'retry' }
  | { action: 'wait'; message: string }
  | { action: 'adopt'; existingId: string }
  | { action: 'set-aside'; message: string }
  | { action: 'drop' };

/** The 409 body's `code`/`error`/`existingId`, or {} for a missing / non-JSON body. Never throws. */
export async function read409Body(response: Response): Promise<Record<string, unknown>> {
  try {
    const body: unknown = await response.clone().json();
    return body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/**
 * Items whose 409 is a conflict to show, not a dedupe to drop. A queued voucher
 * issue opts in by kind too, so one queued by a build that did not yet set
 * `conflictOn409` on it is still set aside, never dropped as if sent.
 */
function optsIntoConflicts(item: QueuedItem): boolean {
  return Boolean(item.conflictOn409) || item.url === '/api/mobile/detailing-reports' || item.kind === 'voucher-generate';
}

/** `…/voucher-forms/<id>/sign` → `…/voucher-forms/<id>`. */
const VOUCHER_SIGN_URL = /^(.*\/api\/mobile\/voucher-forms\/[^/?#]+)\/sign$/;

/**
 * Whether a queued voucher sign's missing answers / readings may still arrive:
 * another queued item, not set aside, that is this voucher's draft save
 * (kind `voucher-draft`, PATCH on the voucher url) or a condition save on it
 * (kind `vehicle-condition`, `…/conditions/<section>`). Kinds as queued by
 * useVoucherDraft.ts / vehicleCondition.ts / voucherOfflineSign.ts.
 */
export function stageSupplierPending(item: QueuedItem, queued: readonly QueuedItem[]): boolean {
  if (item.kind !== 'voucher-sign') return false;
  const voucher = VOUCHER_SIGN_URL.exec(item.url)?.[1];
  if (!voucher) return false;
  return queued.some((other) =>
    other.id !== item.id && !other.failed && (
      (other.kind === 'voucher-draft' && other.url === voucher) ||
      (other.kind === 'vehicle-condition' && other.url.startsWith(`${voucher}/conditions/`))
    ));
}

/**
 * Whether a voucher sign the refused Submit needs may still land: any other
 * queued `voucher-sign` item not set aside. A queued report does not say which
 * voucher it is for (its body has the job id, a sign's url the voucher id), so
 * any pending sign holds it — it replays after the sign either way.
 */
export function signPending(item: QueuedItem, queued: readonly QueuedItem[]): boolean {
  return anySignPending(queued, item.id);
}

/** Any queued `voucher-sign` not set aside (other than `exceptId`) — the same test {@link signPending} holds a Submit on. */
export function anySignPending(queued: readonly Pick<QueuedItem, 'id' | 'kind' | 'failed'>[], exceptId?: string): boolean {
  return queued.some((other) => other.id !== exceptId && !other.failed && other.kind === 'voucher-sign');
}

/** The queue as it is now is needed to classify this 409 (see {@link stageSupplierPending}, {@link signPending}). */
export function needsQueueFor409(body: Record<string, unknown>): boolean {
  return body.code === STAGE_INCOMPLETE_CODE || body.code === SIGNATURES_MISSING_CODE;
}

/** A queued Close voucher refused because the car's Open is unsigned, when the server sent no reason text. */
export const OPEN_VOUCHER_UNSIGNED_QUEUE_MESSAGE = "The car's Open voucher isn't signed yet. Ask the office to void it if it was abandoned.";

/** The set-aside line: the server's reason for a SIGNATURES_MISSING / OPEN_VOUCHER_UNSIGNED refusal, else the code's fixed line. */
function setAsideMessage(code: string, body: Record<string, unknown>): string {
  if (code === SIGNATURES_MISSING_CODE || code === OPEN_VOUCHER_UNSIGNED_CODE) {
    const reason = typeof body.error === 'string' ? body.error.trim() : '';
    return reason || (code === OPEN_VOUCHER_UNSIGNED_CODE ? OPEN_VOUCHER_UNSIGNED_QUEUE_MESSAGE : SIGNATURES_MISSING_QUEUE_MESSAGE);
  }
  return SET_ASIDE_MESSAGE[code] ?? GENERIC_CONFLICT_MESSAGE;
}

/** `queued` = the queue as it is now; read only when {@link needsQueueFor409}. */
export function classify409(item: QueuedItem, body: Record<string, unknown>, queued: readonly QueuedItem[] = []): Conflict409 {
  const code = typeof body.code === 'string' ? body.code : '';
  if (RETRYABLE_409_CODES.has(code)) return { action: 'retry' };
  if (code === STAGE_INCOMPLETE_CODE && stageSupplierPending(item, queued)) return { action: 'wait', message: STAGE_WAITING_QUEUE_MESSAGE };
  if (code === SIGNATURES_MISSING_CODE && signPending(item, queued)) return { action: 'wait', message: SIGNATURES_WAITING_QUEUE_MESSAGE };
  const existingId = typeof body.existingId === 'string' && body.existingId ? body.existingId : null;
  const jsonBody = item.body !== null && typeof item.body === 'object' && !Array.isArray(item.body);
  if (code === 'ID_CONFLICT' && existingId && item.adoptExistingIdOnce && jsonBody) return { action: 'adopt', existingId };
  if (!optsIntoConflicts(item)) return { action: 'drop' };
  return { action: 'set-aside', message: setAsideMessage(code, body) };
}

/** How long a queued item may keep hearing SIGNATURE_PENDING before it is set aside. */
export const SIGNATURE_PENDING_MAX_MS = 24 * 60 * 60 * 1000;
export const SIGNATURE_LOST_MESSAGE = "The signature photo didn't upload — open the voucher and sign again";
export const GENERATE_STALLED_MESSAGE = "Waiting for a signature that didn't sync";

/**
 * A "not yet" item that will never get there: its predecessor was set aside
 * (the PNG for a sign, the sign for a generate), or it has been pending for
 * {@link SIGNATURE_PENDING_MAX_MS}. Returns the set-aside message, or null
 * to keep retrying. `pendingSince` = first SIGNATURE_PENDING seen (absent on
 * the first one — `now` is used).
 */
export function stalledPendingMessage(item: QueuedItem, predecessor: QueuedItem | undefined, now: number): string | null {
  const predecessorLost = Boolean(predecessor?.failed);
  const expired = now - (item.pendingSince ?? now) >= SIGNATURE_PENDING_MAX_MS;
  if (!predecessorLost && !expired) return null;
  if (item.kind === AGREEMENT_SIGN_KIND) return AGREEMENT_SIGNATURE_LOST_MESSAGE;
  return item.kind === 'voucher-generate' ? GENERATE_STALLED_MESSAGE : SIGNATURE_LOST_MESSAGE;
}
