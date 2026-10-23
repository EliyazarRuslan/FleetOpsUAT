/**
 * Send-or-queue for SAS statements (spec 2026-10-23 §4, offline). Every
 * write addresses the statement as `cr-<clientReportId>`, so a draft, photo,
 * sketch, sign or PDF can be queued before the create itself has synced; the
 * server resolves the ref to the caller's own statement. Ordering rides on
 * `waitsFor` (draft → create, sign → draft / create, PDF → sign).
 *
 * PII rule: queued drafts never hold an NRIC (`patchForm(…, false)`); a
 * document (IC / DL, police report, insurance cert …) is never parked in the
 * queue — those need a live connection. Damage photos, the sketch and the
 * signature pad PNGs may queue (same as vouchers).
 */
import { genId, getMobileToken, isOfflineError, MobileApiError, mobileRequest } from '@/lib/mobile/client';
import { currentOwnerId, ownerScopedKey } from '@/lib/mobile/sessionOwner';
import { uploadOrQueuePhotosDetailed } from '@/lib/mobile/photoUpload';
import { clearInFlight, enqueue, markInFlight, removeQueued, type QueuedItem } from '@/lib/offline/queue';
import { submitOrQueue } from '@/lib/offline/submitOrQueue';
import { patchForm, typedNrics, type DraftForm } from './draft';

export const ACCIDENT_KIND = {
  create: 'accident-create',
  draft: 'accident-draft',
  file: 'accident-file',
  sketch: 'accident-sketch',
  sign: 'accident-sign',
  pdf: 'accident-pdf',
} as const;

export type StartOrigin = { jobId: string } | { recoveryId: string } | { vehicleNo: string };

export const statementPath = (ref: string): string => `/api/mobile/accidents/${encodeURIComponent(ref)}`;
export const createQueueId = (clientReportId: string): string => ownerScopedKey(`accident:create:${clientReportId}`);
const draftQueueId = (ref: string) => ownerScopedKey(`accident:${ref}:draft`);
const signQueueId = (ref: string) => ownerScopedKey(`accident:${ref}:sign`);
const clientIdOf = (ref: string): string | null => (ref.startsWith('cr-') ? ref.slice(3) : null);

const isBrowserOffline = () => typeof navigator !== 'undefined' && navigator.onLine === false;

/** Start a statement now or in the queue; either way the screen opens on `cr-<id>`. */
export async function startStatement(origin: StartOrigin): Promise<{ ref: string; queued: boolean }> {
  const clientReportId = genId();
  const out = await withBusyRetry(() => submitOrQueue({
    id: createQueueId(clientReportId), url: '/api/mobile/accidents', body: { clientReportId, origin }, kind: ACCIDENT_KIND.create,
  }));
  return { ref: `cr-${clientReportId}`, queued: out.status === 'queued' };
}

export interface QueueFacts {
  /** The create is still on the phone (nothing server-side can be addressed yet). */
  createQueued: boolean;
  draftQueued: boolean;
  signQueued: boolean;
  pdfQueued: boolean;
  failed: number;
  waiting: number;
}

function belongsTo(item: QueuedItem, ref: string): boolean {
  const cid = clientIdOf(ref);
  const body = item.body as { clientReportId?: unknown } | null;
  return item.url.startsWith(statementPath(ref)) || (cid !== null && item.kind === ACCIDENT_KIND.create && body?.clientReportId === cid);
}

/** This statement's share of the offline queue. Pure. */
export function statementQueueState(items: readonly QueuedItem[], ref: string): QueueFacts {
  const mine = items.filter((i) => belongsTo(i, ref));
  const live = (kind: string) => mine.some((i) => i.kind === kind && !i.failed);
  return {
    createQueued: live(ACCIDENT_KIND.create),
    draftQueued: live(ACCIDENT_KIND.draft),
    signQueued: live(ACCIDENT_KIND.sign),
    pdfQueued: live(ACCIDENT_KIND.pdf),
    failed: mine.filter((i) => i.failed).length,
    waiting: mine.length,
  };
}

/** The queued item a later write must wait for: the queued draft, else the queued create. */
function predecessor(ref: string, facts: Pick<QueueFacts, 'createQueued' | 'draftQueued'>): string | undefined {
  const cid = clientIdOf(ref);
  if (facts.draftQueued) return draftQueueId(ref);
  return facts.createQueued && cid ? createQueueId(cid) : undefined;
}

export type SaveResult =
  | { status: 'saved'; revision: number; sentNrics: Record<string, string> }
  | { status: 'queued' }
  | { status: 'conflict'; message: string };

const BUSY_RETRY_MS = [400, 1200] as const;
const sleep = (ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms); });
const isBusy = (error: unknown): boolean => error instanceof MobileApiError && error.status === 503 && error.code === 'BUSY';

/** A live write the server answered 503 BUSY (case row locked by another write) is retried twice before failing. */
async function withBusyRetry<T>(send: () => Promise<T>): Promise<T> {
  for (const wait of BUSY_RETRY_MS) {
    try {
      return await send();
    } catch (error) {
      if (!isBusy(error)) throw error;
      await sleep(wait);
    }
  }
  return send();
}

/**
 * Edit stamp for every draft save (ms, strictly increasing on this phone). The
 * server ignores a draft no newer than the newest it applied, so a queued
 * offline copy replayed after a live save can never overwrite it.
 */
let lastSeq = 0;
export function nextClientSeq(now = Date.now()): number {
  lastSeq = Math.max(now, lastSeq + 1);
  return lastSeq;
}

const REMOVE_TRIES = 3;

/** Drop the queued twin a live save superseded (retried; the server ignores it anyway if it survives). */
async function removeStaleDraft(id: string): Promise<void> {
  for (let attempt = 1; attempt <= REMOVE_TRIES; attempt += 1) {
    try {
      await removeQueued(id);
      return;
    } catch (error) {
      if (attempt === REMOVE_TRIES) console.warn('[accident sync] stale draft twin not removed:', error);
    }
  }
}

async function queueDraft(ref: string, form: DraftForm, createQueued: boolean): Promise<SaveResult> {
  const cid = clientIdOf(ref);
  await submitOrQueue({
    id: draftQueueId(ref), url: statementPath(ref), method: 'PATCH', body: { form: patchForm(form, false), clientSeq: nextClientSeq() },
    kind: ACCIDENT_KIND.draft, forceQueue: true, ...(createQueued && cid ? { waitsFor: createQueueId(cid) } : {}),
  });
  return { status: 'queued' };
}

/** Autosave: live with the typed NRICs, or queued without any. */
export async function saveDraft(ref: string, form: DraftForm, opts: { revision?: number; createQueued: boolean }): Promise<SaveResult> {
  if (opts.createQueued || isBrowserOffline()) return queueDraft(ref, form, opts.createQueued);
  const id = draftQueueId(ref);
  const sentNrics = typedNrics(form);
  markInFlight(id);
  try {
    const body = { form: patchForm(form, true), ...(opts.revision ? { expectedRevision: opts.revision } : {}), clientSeq: nextClientSeq() };
    const out = await withBusyRetry(() => mobileRequest<{ revision: number }>(statementPath(ref), { method: 'PATCH', body }));
    await removeStaleDraft(id);
    return { status: 'saved', revision: out.revision, sentNrics };
  } catch (error) {
    if (isOfflineError(error)) return queueDraft(ref, form, false);
    if (error instanceof MobileApiError && error.status === 409) return { status: 'conflict', message: error.message };
    throw error;
  } finally {
    clearInFlight(id);
  }
}

export class OnlineOnlyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'OnlineOnlyError';
  }
}

export type UploadKind = 'PHOTO' | 'IC_DL' | 'COMPANY_STAMP' | 'INSURANCE_CERT' | 'POLICE_REPORT' | 'OTHER';

async function parkFile(url: string, id: string, file: Blob, fileName: string, fields: Record<string, string>, waitsFor?: string) {
  await enqueue({
    id, ownerId: currentOwnerId(), url, method: 'POST', kind: url.endsWith('/sketch') ? ACCIDENT_KIND.sketch : ACCIDENT_KIND.file,
    createdAt: Date.now(), body: { blob: file, fieldName: 'file', fileName, fields }, ...(waitsFor ? { waitsFor } : {}),
  });
}

async function sendFile(url: string, file: Blob, fileName: string, fields: Record<string, string>) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.append(k, v);
  fd.append('file', file, fileName);
  return withBusyRetry(() => mobileRequest<unknown>(url, { method: 'POST', formData: fd, timeoutMs: 90_000 }));
}

/**
 * Upload a checklist file. Damage photos queue when offline; documents carry
 * personal data and are never parked on the phone (OnlineOnlyError).
 */
export async function uploadStatementFile(
  ref: string, kind: UploadKind, file: Blob, fileName: string, facts: Pick<QueueFacts, 'createQueued' | 'draftQueued'>,
): Promise<'sent' | 'queued'> {
  const clientFileId = genId();
  const url = `${statementPath(ref)}/files`;
  const fields = { kind, clientFileId };
  const canQueue = kind === 'PHOTO';
  const waits = facts.createQueued ? predecessor(ref, { createQueued: true, draftQueued: false }) : undefined;
  if (!canQueue && (facts.createQueued || isBrowserOffline())) throw new OnlineOnlyError('Connect to the internet to add documents — they hold personal data and are not kept on the phone.');
  if (facts.createQueued || isBrowserOffline()) {
    await parkFile(url, ownerScopedKey(`accident-file:${clientFileId}`), file, fileName, fields, waits);
    return 'queued';
  }
  try {
    await sendFile(url, file, fileName, fields);
    return 'sent';
  } catch (error) {
    if (!isOfflineError(error)) throw error;
    if (!canQueue) throw new OnlineOnlyError('The connection dropped — try the document again when you are back online.');
    await parkFile(url, ownerScopedKey(`accident-file:${clientFileId}`), file, fileName, fields);
    return 'queued';
  }
}

/** Upload the sketch (drawn PNG or a photo); the newest replaces any queued one. */
export async function uploadSketch(ref: string, file: Blob, mode: 'DRAWN' | 'PHOTO', facts: Pick<QueueFacts, 'createQueued'>): Promise<'sent' | 'queued'> {
  const fields = { mode, clientFileId: genId() };
  const url = `${statementPath(ref)}/sketch`;
  const id = ownerScopedKey(`accident:${ref}:sketch`);
  const name = mode === 'DRAWN' ? 'sketch.png' : 'sketch.jpg';
  const waits = facts.createQueued ? predecessor(ref, { createQueued: true, draftQueued: false }) : undefined;
  if (facts.createQueued || isBrowserOffline()) {
    await parkFile(url, id, file, name, fields, waits);
    return 'queued';
  }
  try {
    await sendFile(url, file, name, fields);
    await removeQueued(id).catch(() => undefined);
    return 'sent';
  } catch (error) {
    if (!isOfflineError(error)) throw error;
    await parkFile(url, id, file, name, fields);
    return 'queued';
  }
}

async function placeSignature(blob: Blob, token: string): Promise<{ id: string; landed: boolean }> {
  const id = genId();
  const file = new File([blob], 'signature.png', { type: 'image/png' });
  const res = await uploadOrQueuePhotosDetailed([{ file, previewUrl: '', kind: 'image' }], token, undefined, { clientPhotoIds: [id] });
  if (res.rejected.length > 0) throw new Error('The signature could not be saved — sign again.');
  return { id, landed: res.urls.length > 0 };
}

export interface SignInput {
  driver: Blob;
  policyholder: Blob | null;
  /** NRICs typed on this phone that have not reached the server yet. */
  nricPending: boolean;
  facts: Pick<QueueFacts, 'createQueued' | 'draftQueued'>;
}

export type SignResult = { status: 'signed' } | { status: 'queued' };

/** Sign now, or queue behind the draft / create (never while an NRIC exists only on this phone). */
export async function signStatement(ref: string, input: SignInput): Promise<SignResult> {
  if (input.nricPending) throw new OnlineOnlyError('Connect to the internet first — the NRIC typed on this phone has not been saved yet.');
  const token = getMobileToken();
  if (!token) throw new Error('Your session expired — sign in again.');
  const driver = await placeSignature(input.driver, token);
  const holder = input.policyholder ? await placeSignature(input.policyholder, token) : null;
  const body = { driver: { clientPhotoId: driver.id }, ...(holder ? { policyholder: { clientPhotoId: holder.id } } : {}) };
  const waitsFor = predecessor(ref, input.facts) ?? (!driver.landed ? driver.id : undefined);
  const send = (queueOnly: boolean) => withBusyRetry(() => submitOrQueue({
    id: signQueueId(ref), url: `${statementPath(ref)}/sign`, body, kind: ACCIDENT_KIND.sign, conflictOn409: true,
    ...(queueOnly ? { forceQueue: true } : {}), ...(waitsFor ? { waitsFor } : {}),
  }));
  const out = await send(Boolean(waitsFor) || !driver.landed || (holder !== null && !holder.landed));
  if (out.status === 'sent') return { status: 'signed' };
  if (out.status === 'conflict' && out.code !== 'SIGNATURE_PENDING') throw new Error('This statement can no longer be signed — reload it.');
  if (out.status === 'conflict') await send(true);
  return { status: 'queued' };
}

/** Make the PDF now, or queue it behind a queued sign (409 SIGNATURE_PENDING retries). */
export async function generatePdf(ref: string, signQueued: boolean): Promise<'ready' | 'queued'> {
  const send = (queueOnly: boolean) => withBusyRetry(() => submitOrQueue({
    id: ownerScopedKey(`accident:${ref}:pdf`), url: `${statementPath(ref)}/pdf`, body: {}, kind: ACCIDENT_KIND.pdf, conflictOn409: true,
    ...(queueOnly ? { forceQueue: true } : {}), ...(signQueued ? { waitsFor: signQueueId(ref) } : {}),
  }));
  const out = await send(signQueued);
  if (out.status === 'sent') return 'ready';
  if (out.status === 'conflict' && out.code !== 'SIGNATURE_PENDING') throw new Error('This statement was voided — no PDF can be made.');
  if (out.status === 'conflict') await send(true);
  return 'queued';
}
