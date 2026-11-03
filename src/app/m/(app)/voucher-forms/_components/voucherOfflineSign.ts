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
 * Issue (`voucher-generate`, `awaitSignatures`) waits for the last queued
 * sign. Ordering: `flushQueue` / sw-replay replay oldest-first and honour
 * `waitsFor`; if a predecessor is released early (stuck past its retry
 * budget) the server answers 409 SIGNATURE_PENDING, which both replayers
 * treat as "not yet" — back off and retry, never drop or set aside.
 */
import { genId, getMobileToken } from '@/lib/mobile/client';
import { ownerScopedKey } from '@/lib/mobile/sessionOwner';
import { uploadOrQueuePhotosDetailed } from '@/lib/mobile/photoUpload';
import { submitOrQueue } from '@/lib/offline/submitOrQueue';
import type { QueuedItem } from '@/lib/offline/queue';
import type { VehicleVoucherForm } from '@/lib/vehicleVouchers/types';

export const VOUCHER_SIGN_KIND = 'voucher-sign';
export const VOUCHER_GENERATE_KIND = 'voucher-generate';

const voucherUrl = (voucherId: string | number) => `/api/mobile/voucher-forms/${voucherId}`;

export type SignResult = { status: 'signed'; voucher: VehicleVoucherForm } | { status: 'queued'; queueId: string };
export type GenerateResult = { status: 'generated'; pdfUrl: string } | { status: 'queued' };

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
      // The PNG's queue item id IS its clientPhotoId (photoUpload.ts).
      ...(png.url ? {} : { waitsFor: signatureClientPhotoId }),
    });

  const outcome = await send(!png.url);
  if (outcome.status === 'sent') return { status: 'signed', voucher: outcome.data };
  if (outcome.status === 'queued') return { status: 'queued', queueId };
  // The image landed but is not readable yet (storage lag) — let the queue retry it.
  if (outcome.code === 'SIGNATURE_PENDING') {
    await send(true);
    return { status: 'queued', queueId };
  }
  if (outcome.code === 'SECTION_LOCKED') throw new Error('This part of the voucher is already signed and locked.');
  throw new Error('This voucher changed elsewhere and can no longer be signed — reload it.');
}

/** Issue the PDF now, or queue it behind the signs still syncing (`lastSignQueueId`). */
export async function generateOrQueue(voucherId: string, lastSignQueueId: string | null): Promise<GenerateResult> {
  const outcome = await submitOrQueue<{ pdfUrl: string }>({
    id: ownerScopedKey(`voucher:${voucherId}:generate`),
    url: `${voucherUrl(voucherId)}/generate`,
    method: 'POST',
    body: { awaitSignatures: true },
    kind: VOUCHER_GENERATE_KIND,
    ...(lastSignQueueId ? { forceQueue: true, waitsFor: lastSignQueueId } : {}),
  });
  if (outcome.status === 'sent') return { status: 'generated', pdfUrl: outcome.data.pdfUrl };
  return { status: 'queued' };
}

export interface VoucherQueueState {
  /** slotKey → printed name, for signs still in the queue (not set aside). */
  pendingSignatures: Record<string, string>;
  /** Queue id of the newest pending sign — a queued generate waits for it. */
  lastSignQueueId: string | null;
  generateQueued: boolean;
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
    waiting: mine.length + items.filter((i) => pngIds.has(i.id)).length,
  };
}
