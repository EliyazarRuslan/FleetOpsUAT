/**
 * Offline-capable rental-agreement signing for the CCR phone (spec: signing
 * is part of the Open Rental handover and must work with no signal).
 *
 * A signature is two queued writes chained in order, as for vouchers
 * (voucherOfflineSign.ts):
 *   1. the PNG — `/api/mobile/photos` through the photo queue under a
 *      caller-minted `clientPhotoId` (its queue id is that id);
 *   2. the sign — `agreement-sign`, carrying `clientSignId` (the server
 *      answers a replay of the same id with 200) and `signatureClientPhotoId`.
 *      While the PNG is still queued the sign is queued too, `waitsFor` it.
 * "Can't get signature" is one write, `agreement-unable`, keyed by `clientId`.
 *
 * Both kinds opt into conflicts (`conflictOn409`): a queued write the server
 * later refuses (agreement replaced, voided, signed on another phone, visit
 * closed) is set aside on /m/sync with a line the CCR can act on
 * (conflict409.ts, mirrored in public/sw-replay.js); SIGNATURE_PENDING is
 * "not yet" and retried.
 */
import { genId, getMobileToken } from '@/lib/mobile/client';
import { ownerScopedKey } from '@/lib/mobile/sessionOwner';
import { uploadOrQueuePhotosDetailed } from '@/lib/mobile/photoUpload';
import { submitOrQueue } from '@/lib/offline/submitOrQueue';
import { claimQueued, discardQueued, isInFlight, listQueued, releaseClaim, removeQueued, type QueuedItem } from '@/lib/offline/queue';
import { requestImmediateFlush } from '@/lib/offline/useOfflineQueue';
import { AGREEMENT_SIGN_KIND, AGREEMENT_UNABLE_KIND, agreementConflictMessage } from '@/lib/offline/conflict409';

export { AGREEMENT_SIGN_KIND, AGREEMENT_UNABLE_KIND };

/** The server's answer to a sign / unable (mobileView.ts `MobileSigningStatus`). */
export interface AgreementSigningStatus {
  signingId: string;
  status: 'placing' | 'awaiting' | 'signed' | 'unable' | 'voided' | 'replaced';
  stampStatus: 'pending' | 'done' | 'failed' | null;
  signerName: string | null;
  signedUrl: string | null;
}

export type AgreementSignResult =
  | { status: 'signed'; signing: AgreementSigningStatus }
  | { status: 'queued'; queueId: string };

export type AgreementUnableResult =
  | { status: 'unable'; signing: AgreementSigningStatus }
  | { status: 'queued'; queueId: string };

export interface AgreementSignerFields {
  name: string;
  designation?: string;
  /** Last three digits and the letter, e.g. `123A` — absent when `noNric`. */
  nricLast4?: string;
  /** D12: no NRIC (e.g. passport) — `idNote` says what was seen instead. */
  noNric?: boolean;
  idNote?: string;
  /** When the customer signed, ISO with offset; defaults to now. */
  signedAt?: string;
}

export interface SignAgreementInput {
  assignmentId: string;
  signingId: string;
  originalSha256: string;
  png: Blob;
  fields: AgreementSignerFields;
}

export interface MarkUnableInput {
  assignmentId: string;
  signingId: string;
  originalSha256: string;
  reason: 'customer_refused' | 'signatory_absent' | 'other';
  note?: string;
}

const SESSION_EXPIRED = 'Your session expired — sign in again.';

/** `/api/mobile/assignments/<id>/agreement-signing` — the url every agreement write of this job starts with. */
export const agreementBase = (assignmentId: string) =>
  `/api/mobile/assignments/${encodeURIComponent(assignmentId)}/agreement-signing`;

function objectUrl(blob: Blob): string {
  return typeof URL.createObjectURL === 'function' ? URL.createObjectURL(blob) : '';
}

/** Upload (or queue) the PNG under a known id. Throws when it could not even be parked. */
async function placeSignaturePng(blob: Blob, token: string, clientPhotoId: string): Promise<{ url: string | null }> {
  const file = new File([blob], 'agreement-signature.png', { type: 'image/png' });
  const previewUrl = objectUrl(blob);
  try {
    const result = await uploadOrQueuePhotosDetailed([{ file, previewUrl, kind: 'image' }], token, undefined, {
      clientPhotoIds: [clientPhotoId],
    });
    if (result.rejected.length > 0) throw new Error('The signature could not be saved — sign again.');
    return { url: result.urls[0] ?? null };
  } finally {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
  }
}

/** The sign body the server expects (schemas.ts `signBodySchema`): exactly one NRIC branch. */
function signBody(input: SignAgreementInput, clientSignId: string, signatureClientPhotoId: string) {
  const { fields } = input;
  const nric = fields.noNric === true
    ? { noNric: true as const, idNote: (fields.idNote ?? '').trim() }
    : { nricLast4: (fields.nricLast4 ?? '').trim().toUpperCase() };
  return {
    signingId: input.signingId,
    originalSha256: input.originalSha256.toLowerCase(),
    clientSignId,
    signatureClientPhotoId,
    name: fields.name.trim(),
    designation: (fields.designation ?? '').trim(),
    agreed: true as const,
    signedAt: fields.signedAt ?? new Date().toISOString(),
    ...nric,
  };
}

/** A live refusal, thrown with the line the phone shows (same words as the sync screen). */
function conflictError(code?: string, message?: string): Error {
  // Some refusals carry only their code as `error` (routeKit): never show a raw code.
  const words = message && message !== code ? message : null;
  return new Error(agreementConflictMessage(code) ?? words ?? 'This agreement changed in the office — reload it.');
}

export async function signAgreementOffline(input: SignAgreementInput): Promise<AgreementSignResult> {
  const token = getMobileToken();
  if (!token) throw new Error(SESSION_EXPIRED);
  const clientSignId = genId();
  const clientPhotoId = genId();
  const png = await placeSignaturePng(input.png, token, clientPhotoId);
  // The PNG's queue item id IS its clientPhotoId (photoUpload.ts).
  const waitsFor = png.url ? null : clientPhotoId;
  const queueId = ownerScopedKey(`agreement-sign:${clientSignId}`);
  const send = (queueOnly: boolean) =>
    submitOrQueue<{ signing: AgreementSigningStatus }>({
      id: queueId,
      url: `${agreementBase(input.assignmentId)}/sign`,
      method: 'POST',
      body: signBody(input, clientSignId, clientPhotoId),
      kind: AGREEMENT_SIGN_KIND,
      conflictOn409: true,
      ...(queueOnly ? { forceQueue: true } : {}),
      ...(waitsFor ? { waitsFor } : {}),
    });

  const outcome = await send(waitsFor !== null);
  if (outcome.status === 'sent') return { status: 'signed', signing: outcome.data.signing };
  if (outcome.status === 'queued') return { status: 'queued', queueId };
  // The image landed but is not readable yet (storage lag) — the queue retries it.
  if (outcome.code === 'SIGNATURE_PENDING') {
    await send(true);
    return { status: 'queued', queueId };
  }
  throw conflictError(outcome.code, outcome.message);
}

export async function markUnableOffline(input: MarkUnableInput): Promise<AgreementUnableResult> {
  if (!getMobileToken()) throw new Error(SESSION_EXPIRED);
  const clientId = genId();
  const note = input.note?.trim();
  const queueId = ownerScopedKey(`agreement-unable:${clientId}`);
  const outcome = await submitOrQueue<{ signing: AgreementSigningStatus }>({
    id: queueId,
    url: `${agreementBase(input.assignmentId)}/unable`,
    method: 'POST',
    body: {
      signingId: input.signingId,
      originalSha256: input.originalSha256.toLowerCase(),
      clientId,
      reason: input.reason,
      ...(note ? { note } : {}),
    },
    kind: AGREEMENT_UNABLE_KIND,
    conflictOn409: true,
  });
  if (outcome.status === 'sent') return { status: 'unable', signing: outcome.data.signing };
  if (outcome.status === 'queued') return { status: 'queued', queueId };
  throw conflictError(outcome.code, outcome.message);
}

const AGREEMENT_KINDS: ReadonlySet<string> = new Set([AGREEMENT_SIGN_KIND, AGREEMENT_UNABLE_KIND]);

/** This job's agreement writes still to replay (not set aside), oldest first. Pure. */
export function queuedSigningItems(items: readonly QueuedItem[], assignmentId: string): QueuedItem[] {
  const base = `${agreementBase(assignmentId)}/`;
  return items
    .filter((i) => AGREEMENT_KINDS.has(i.kind) && !i.failed && i.url.startsWith(base))
    .sort((a, b) => a.createdAt - b.createdAt);
}

/** What this job has queued — the newest write wins — so the screen hides the other option. */
export async function pendingSigningFor(assignmentId: string): Promise<'sign' | 'unable' | null> {
  let items: QueuedItem[];
  try {
    items = await listQueued();
  } catch (err) {
    console.error('[agreement-signing] could not read the queue', err);
    return null;
  }
  const queued = queuedSigningItems(items, assignmentId);
  const newest = queued[queued.length - 1];
  if (!newest) return null;
  return newest.kind === AGREEMENT_SIGN_KIND ? 'sign' : 'unable';
}

/** Shown when the queued signature is on its way to the server right now. */
export const SIGN_UPLOADING_NOW = 'The signature is uploading right now — wait a moment, then check again.';

export type GiveUpResult = AgreementUnableResult | { status: 'in-flight' };

/** Hold every queued sign of this job (no replayer may send it meanwhile); null when one is being sent now. */
async function claimQueuedSigns(assignmentId: string): Promise<QueuedItem[] | null> {
  const signs = queuedSigningItems(await listQueued(), assignmentId).filter((i) => i.kind === AGREEMENT_SIGN_KIND);
  const held: QueuedItem[] = [];
  for (const item of signs) {
    const claimed = isInFlight(item.id) ? null : await claimQueued(item.id);
    if (!claimed) {
      await releaseSigns(held);
      return null;
    }
    held.push(claimed);
  }
  return held;
}

async function releaseSigns(held: readonly QueuedItem[]): Promise<void> {
  for (const item of held) {
    try {
      await releaseClaim(item.id, item.claimedUntil);
    } catch (err) {
      console.error('[agreement-signing] could not release a held sign', item.id, err);
    }
  }
}

/** Drop a held sign, then its signature image (the sign first: it waits for the image). */
async function dropSign(item: QueuedItem): Promise<void> {
  await removeQueued(item.id, item.claimedUntil);
  const photoId = (item.body as { signatureClientPhotoId?: unknown } | null)?.signatureClientPhotoId;
  if (typeof photoId === 'string' && photoId) await discardQueued(photoId);
}

/**
 * "Can't get signature" (D6), also over a sign still queued on the phone.
 * Every queued sign of the job is held first (if one is being sent this very
 * moment: 'in-flight', nothing changes); the can't-sign is then sent or
 * queued, and only once it is saved are the held signs and their images
 * dropped — a failure keeps the customer's signature queued as it was.
 */
export async function giveUpAndMarkUnable(input: MarkUnableInput): Promise<GiveUpResult> {
  const held = await claimQueuedSigns(input.assignmentId);
  if (!held) return { status: 'in-flight' };
  let result: AgreementUnableResult;
  try {
    result = await markUnableOffline(input);
  } catch (err) {
    await releaseSigns(held);
    throw err;
  }
  for (const item of held) {
    try {
      await dropSign(item);
    } catch (err) {
      console.error('[agreement-signing] could not drop a held sign', item.id, err);
    }
  }
  return result;
}

/** This job's agreement writes still queued, or null when the queue cannot be read (logged). */
async function queuedFor(assignmentId: string): Promise<QueuedItem[] | null> {
  try {
    return queuedSigningItems(await listQueued(), assignmentId);
  } catch (err) {
    console.error('[agreement-signing] could not read the queue', err);
    return null;
  }
}

/**
 * Push this job's queued agreement writes now (the Delivered press). Uses the
 * app's deliberate flush (`requestImmediateFlush`): clears backoff, chains
 * behind a pass already running (the `online` auto-flush) and refreshes the
 * sync badge. The queue replays oldest first and honours `waitsFor`, so the
 * signature PNG goes before its sign. One more pass runs when the first one
 * sent something and this job's writes remain — a sign that sorted ahead of
 * its PNG (same-millisecond `createdAt`) goes on the second.
 *
 * 'clear' once none of this job's agreement writes are left to send — one
 * set aside is not pending: the server decides on Delivered. 'pending' when
 * something is still queued (offline, or a retry is due later) or the queue
 * cannot be read.
 */
export async function flushSigningFor(assignmentId: string): Promise<'clear' | 'pending'> {
  const before = await queuedFor(assignmentId);
  if (before && before.length === 0) return 'clear';
  for (let pass = 0; pass < 2; pass += 1) {
    const { sent } = await requestImmediateFlush();
    const left = await queuedFor(assignmentId);
    if (left === null) return 'pending';
    if (left.length === 0) return 'clear';
    if (sent === 0) break;
  }
  return 'pending';
}
