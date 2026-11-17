/**
 * Offline-capable signing + issue for a voucher (plan Task 2.3, spec §6.5).
 *
 * A signature is two queued writes chained in order:
 *   1. the PNG — `/api/mobile/photos` through the photo queue, with a
 *      caller-minted `clientPhotoId` (so its server key, and its queue id,
 *      are known up front);
 *   2. the sign — `voucher-sign`, carrying `clientSignatureId` (idempotent
 *      replay) and `signatureClientPhotoId` (the server derives the URL);
 *      when the PNG is still queued it is queued too, `waitsFor` the PNG.
 * Issue (`voucher-generate`, `awaitSignatures` + `expectSlots`) follows each
 * signature and waits for the last queued sign; the server holds it (409
 * SIGNATURE_PENDING) until the slots it expects are on the server. One queued
 * issue per voucher (fixed id): a later stage's replaces an earlier one, which
 * is safe — replay is oldest-first, so the earlier sign lands before it.
 * Ordering: `flushQueue` / sw-replay replay oldest-first and honour
 * `waitsFor`; if a predecessor is released early (stuck past its retry
 * budget) the server answers 409 SIGNATURE_PENDING, which both replayers
 * treat as "not yet" — back off and retry, never drop or set aside.
 *
 * Damage billing: a check-in leg needs its walk-around set on the server
 * before the sign lands. A sign whose PNG went live while walk-around shots
 * are still queued is queued too, `waitsFor` the newest of them (oldest-first
 * replay sends the rest before it); a queued PNG already sits behind them.
 * If the server still lacks angles when the sign replays it answers 409
 * WALKAROUND_INCOMPLETE and the sign is set aside for /m/sync.
 */
import { genId, getMobileToken, MobileApiError } from '@/lib/mobile/client';
import { ownerScopedKey } from '@/lib/mobile/sessionOwner';
import { uploadOrQueuePhotosDetailed } from '@/lib/mobile/photoUpload';
import { STAGE_INCOMPLETE_CODE } from '@/lib/vehicleVouchers/stages';
import { damageBillingEnabledInBrowserBundle } from '@/lib/damageBilling/flag';
import { submitOrQueue } from '@/lib/offline/submitOrQueue';
import { listQueued, type QueuedItem } from '@/lib/offline/queue';
import type { VehicleVoucherForm } from '@/lib/vehicleVouchers/types';

export const VOUCHER_SIGN_KIND = 'voucher-sign';
export const VOUCHER_GENERATE_KIND = 'voucher-generate';

const voucherUrl = (voucherId: string | number) => `/api/mobile/voucher-forms/${voucherId}`;

export type SignResult = { status: 'signed'; voucher: VehicleVoucherForm } | { status: 'queued'; queueId: string };
/** `final`: every stage is signed and the voucher is now SIGNED; else an interim PDF of the stages so far. */
export type GenerateResult = { status: 'generated'; pdfUrl: string; final: boolean } | { status: 'queued' };

function objectUrl(blob: Blob): string {
  return typeof URL.createObjectURL === 'function' ? URL.createObjectURL(blob) : '';
}

/** Upload (or queue) the PNG under a known id. Throws when it could not even be parked. */
async function placeSignaturePng(blob: Blob, token: string, clientPhotoId: string): Promise<{ url: string | null }> {
  const file = new File([blob], 'signature.png', { type: 'image/png' });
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

/** Queue id of the newest walk-around shot still waiting to upload, or null. Pure. */
export function newestQueuedWalkaround(items: readonly QueuedItem[]): string | null {
  const shots = items.filter((i) => {
    const fields = (i.body as { fields?: Record<string, unknown> } | null)?.fields;
    return !i.failed && fields?.category === 'vehicle-condition' && fields.kind === 'WALKAROUND';
  });
  return shots.toSorted((a, b) => a.createdAt - b.createdAt).at(-1)?.id ?? null;
}

async function walkaroundPredecessor(): Promise<string | null> {
  if (!damageBillingEnabledInBrowserBundle()) return null;
  try {
    return newestQueuedWalkaround(await listQueued());
  } catch (err) {
    console.error('[voucher sign] could not read the queue for walk-around shots', err);
    return null;
  }
}

export const WALKAROUND_INCOMPLETE_SIGN_MESSAGE = 'Walk-around photos are missing for this leg — take all eight, then sign.';

export const STAGE_INCOMPLETE_SIGN_MESSAGE = 'Some answers in this stage are still missing — complete them, then sign.';

export interface SignSlotInput {
  voucherId: string;
  slotKey: string;
  name: string;
  blob: Blob;
}

export async function signVoucherSlot({ voucherId, slotKey, name, blob }: SignSlotInput): Promise<SignResult> {
  const token = getMobileToken();
  if (!token) throw new Error('Your session expired — sign in again.');
  const clientSignatureId = genId();
  const signatureClientPhotoId = genId();
  const png = await placeSignaturePng(blob, token, signatureClientPhotoId);
  const waitsFor = png.url ? await walkaroundPredecessor() : signatureClientPhotoId;

  const queueId = ownerScopedKey(`voucher-sign:${clientSignatureId}`);
  const send = (queueOnly: boolean) =>
    submitOrQueue<VehicleVoucherForm>({
      id: queueId,
      url: `${voucherUrl(voucherId)}/sign`,
      method: 'POST',
      body: { slotKey, name, clientSignatureId, signatureClientPhotoId, ...(png.url ? { url: png.url } : {}) },
      kind: VOUCHER_SIGN_KIND,
      conflictOn409: true,
      ...(queueOnly ? { forceQueue: true } : {}),
      // The PNG's queue item id IS its clientPhotoId (photoUpload.ts); else a queued walk-around shot.
      ...(waitsFor ? { waitsFor } : {}),
    });

  const outcome = await send(waitsFor !== null);
  if (outcome.status === 'sent') return { status: 'signed', voucher: outcome.data };
  if (outcome.status === 'queued') return { status: 'queued', queueId };
  // The image landed but is not readable yet (storage lag) — let the queue retry it.
  if (outcome.code === 'SIGNATURE_PENDING') {
    await send(true);
    return { status: 'queued', queueId };
  }
  if (outcome.code === 'SECTION_LOCKED') throw new Error('This part of the voucher is already signed and locked.');
  if (outcome.code === 'WALKAROUND_INCOMPLETE') throw new Error(WALKAROUND_INCOMPLETE_SIGN_MESSAGE);
  if (outcome.code === STAGE_INCOMPLETE_CODE) throw new Error(outcome.message || STAGE_INCOMPLETE_SIGN_MESSAGE);
  throw new Error('This voucher changed elsewhere and can no longer be signed — reload it.');
}

export const GENERATE_CONFLICT_MESSAGE = 'This voucher changed elsewhere and can no longer be issued — reload it.';

/**
 * Issue the PDF for the stages signed so far, or queue it behind the signs
 * still syncing (`lastSignQueueId`). `expectSlots` = the slots just signed:
 * the server answers 409 SIGNATURE_PENDING until each is on the server, so a
 * queued issue never prints a stage the customer just signed as pending. A
 * live SIGNATURE_PENDING (the sign not readable yet) parks the issue in the
 * queue, which retries it. `conflictOn409`: a queued issue the server later
 * refuses (old form, missing readings, voucher no longer a draft) is set aside
 * on /m/sync instead of being dropped as if it had been sent; a live refusal
 * is thrown with the server's words.
 */
export async function generateOrQueue(
  voucherId: string,
  lastSignQueueId: string | null,
  expectSlots: readonly string[] = [],
): Promise<GenerateResult> {
  const send = (queueOnly: boolean) =>
    submitOrQueue<{ pdfUrl: string; final?: boolean }>({
      id: ownerScopedKey(`voucher:${voucherId}:generate`),
      url: `${voucherUrl(voucherId)}/generate`,
      method: 'POST',
      body: { awaitSignatures: true, expectSlots: [...expectSlots] },
      kind: VOUCHER_GENERATE_KIND,
      conflictOn409: true,
      ...(queueOnly ? { forceQueue: true } : {}),
      ...(lastSignQueueId ? { waitsFor: lastSignQueueId } : {}),
    });
  const outcome = await send(lastSignQueueId !== null);
  if (outcome.status === 'sent') return { status: 'generated', pdfUrl: outcome.data.pdfUrl, final: outcome.data.final === true };
  if (outcome.status === 'queued') return { status: 'queued' };
  if (outcome.code === 'SIGNATURE_PENDING') {
    await send(true);
    return { status: 'queued' };
  }
  throw new MobileApiError(outcome.message || GENERATE_CONFLICT_MESSAGE, 409, outcome.code);
}

export interface VoucherQueueState {
  /** slotKey → printed name, for signs still in the queue (not set aside). */
  pendingSignatures: Record<string, string>;
  /** Queue id of the newest pending sign — a queued generate waits for it. */
  lastSignQueueId: string | null;
  generateQueued: boolean;
  /** An issue of this voucher was set aside on /m/sync — its PDF may lag its signatures. */
  generateFailed: boolean;
  /** Every queued write of this voucher (draft, signs + their PNGs, generate, conditions). */
  waiting: number;
}

/** This voucher's share of the offline queue. Pure. */
export function voucherQueueState(items: readonly QueuedItem[], voucherId: string | number): VoucherQueueState {
  const base = voucherUrl(voucherId);
  const mine = items.filter((i) => i.url === base || i.url.startsWith(`${base}/`));
  const signs = mine.filter((i) => i.kind === VOUCHER_SIGN_KIND && !i.failed).toSorted((a, b) => a.createdAt - b.createdAt);
  const pngIds = new Set(signs.flatMap((s) => (s.waitsFor ? [s.waitsFor] : [])));
  const pendingSignatures: Record<string, string> = {};
  for (const s of signs) {
    const body = (s.body ?? {}) as { slotKey?: unknown; name?: unknown };
    if (typeof body.slotKey === 'string') pendingSignatures[body.slotKey] = typeof body.name === 'string' ? body.name : '';
  }
  return {
    pendingSignatures,
    lastSignQueueId: signs.at(-1)?.id ?? null,
    generateQueued: mine.some((i) => i.kind === VOUCHER_GENERATE_KIND && !i.failed),
    generateFailed: mine.some((i) => i.kind === VOUCHER_GENERATE_KIND && Boolean(i.failed)),
    waiting: mine.length + items.filter((i) => pngIds.has(i.id)).length,
  };
}
