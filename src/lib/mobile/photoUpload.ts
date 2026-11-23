import { ownerFromToken } from './sessionOwner';
import { enqueue, isPermanentRejection } from '@/lib/offline/queue';
import { genId } from '@/lib/mobile/client';
import { postPhotoWithPendingRetry } from './photoPost';

export interface PickedPhoto {
  /** Resized image (JPEG) or the captured video as-is, wrapped as a File. */
  file: File;
  /** Object URL for preview — revoke on removal. */
  previewUrl: string;
  /** Image (downsampled) or video (uploaded as captured). */
  kind: 'image' | 'video';
  /** Video length read at pick time; undefined for images or undecodable clips. */
  durationSec?: number;
}

// Photo/video POSTs get a generous ceiling (PHOTO_TIMEOUT_MS, photoPost.ts) —
// clips can be large — but never hang forever.

/**
 * True for a fetch-level network failure (offline mid-request, DNS failure,
 * etc. — `fetch` rejects with a `TypeError`) or our own timeout firing (a
 * `DOMException` named `TimeoutError`). Both mean the link is unusable right
 * now: queue instead of surfacing the error or dropping the photo.
 */
function shouldQueue(err: unknown): boolean {
  if (err instanceof TypeError) return true;
  return err instanceof DOMException && err.name === 'TimeoutError';
}

/**
 * A non-transient 4xx the server will never accept as-is on retry — a
 * malformed/too-large upload, an unsupported file type, an auth problem, etc.
 * Delegates to the offline queue's {@link isPermanentRejection} so the two
 * classifications (this module's refusal vs. the queue's own permanent-
 * rejection retry cutoff) cannot drift apart. Every other non-OK status (3xx,
 * 408, 429, 5xx) is treated as transient and queued for replay like a network
 * error — fail-safe, so an unrecognised status never silently loses a photo.
 */
function isRefused(status: number): boolean {
  return isPermanentRejection(status);
}

/**
 * Short reason phrase for a server refusal (a non-transient 4xx) — feeds the
 * "refused by the server (…)" sentence in {@link rejectedPhotoMessage}. Not
 * used for the 0 / 2xx cases — those get their own full sentence there
 * instead of this parenthetical, since "refused by the server" doesn't fit a
 * client-side error or a malformed-but-successful response.
 */
function refusalReason(status: number): string {
  if (status === 413) return 'too large';
  if (status === 415) return 'unsupported type';
  return 'rejected';
}

/** Plain-English explanation stored as the queued item's `lastError` — read by the `/m/sync` screen. */
function describeRefusal(status: number): string {
  if (status === 413) return 'Photo too large — refused by the server';
  if (status === 415) return 'Unsupported file type';
  if (status === 0) return 'Upload failed on this phone';
  if (status >= 200 && status < 300) return 'Server answered but the response was unreadable';
  return `Photo refused (HTTP ${status})`;
}

export interface RejectedPhoto {
  photo: PickedPhoto;
  /**
   * The status behind the refusal: `0` for a client-side error (an
   * unexpected thrown exception that wasn't a network failure), a 2xx for a
   * malformed response body, or a non-transient 4xx (e.g. 413) the server
   * explicitly refused.
   */
  status: number;
}

export interface PhotoUploadResult {
  /** Public URLs of photos uploaded now. */
  urls: string[];
  /**
   * Photos parked in the offline queue for a later replay: offline, no
   * token, a network error, a timeout, or any non-OK response that isn't a
   * refusal (3xx, 429, 5xx). Auto-replayed by the queue's flush.
   */
  queued: number;
  /**
   * Photos that could not be uploaded for a reason retrying won't fix on its
   * own. Enqueued PRE-FAILED (see `queuePhotoRefused`) so they survive a tab
   * kill and surface on `/m/sync` under "Needs attention" instead of being
   * lost or silently retried forever — a human retries (after fixing the
   * photo) or deletes them from that screen. Still reported here too, so a
   * caller that wants to react immediately (e.g. a warning log) can.
   */
  rejected: RejectedPhoto[];
}

/**
 * One-line, plural-aware summary of a batch of refused photos, for a form's
 * error banner. The whole sentence — not just a parenthetical — varies by
 * WHERE the refusal came from (taken from the FIRST item; a mixed-reason
 * batch is rare and a banner only needs one):
 *  - a server 4xx → "N photo(s) were refused by the server (too large /
 *    unsupported type / rejected). They are kept under Sync — retry or
 *    delete them there." ("refused by the server" only makes sense here.)
 *  - status 0 (a client-side error — this phone couldn't even complete the
 *    upload) → "N photo(s) could not be uploaded from this phone. …"
 *  - a malformed 2xx (the server answered, but not usefully) → "N photo(s)
 *    got an unreadable response from the server. …"
 */
export function rejectedPhotoMessage(rejected: RejectedPhoto[]): string {
  if (rejected.length === 0) return '';
  const n = rejected.length;
  const status = rejected[0].status;
  const plural = n === 1 ? '' : 's';
  const itThey = n === 1 ? 'It is' : 'They are';

  if (status === 0) {
    return `${n} photo${plural} could not be uploaded from this phone. ${itThey} kept under Sync — retry there.`;
  }
  if (status >= 200 && status < 300) {
    return `${n} photo${plural} got an unreadable response from the server. ${itThey} kept under Sync — retry there.`;
  }
  const wasWere = n === 1 ? 'was' : 'were';
  if (isRefused(status)) {
    const reason = refusalReason(status);
    return `${n} photo${plural} ${wasWere} refused by the server (${reason}). ${itThey} kept under Sync — retry or delete ${n === 1 ? 'it' : 'them'} there.`;
  }
  // Anything else (e.g. a transient status whose queue attempt itself failed
  // to park) — a plain fallback rather than a nonsensical "refused" wording.
  return `${n} photo${plural} ${wasWere} refused (HTTP ${status}). ${itThey} kept under Sync — retry there.`;
}

type Outcome = { url: string } | { queued: true } | { rejected: number };

/**
 * Photos sent at the same time. The in-app camera hands over up to 20 shots in
 * one go; sent all together they share one mobile uplink, each crawls towards
 * its timeout, and the server takes the whole burst at once. Three keeps a
 * multi-photo save quick without that.
 */
export const UPLOAD_CONCURRENCY = 3;

/** `fn` over `items`, at most `limit` running at a time; results in input order. `fn` must not throw. */
async function mapLimited<T, R>(items: readonly T[], limit: number, fn: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const lane = async (): Promise<void> => {
    const i = next;
    next += 1;
    if (i >= items.length) return;
    results[i] = await fn(items[i], i);
    return lane();
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, lane));
  return results;
}

/**
 * Upload picked photos to the generic mobile photo endpoint.
 *
 * Three outcomes per photo:
 *  - uploaded now → its public URL;
 *  - queued for later replay → offline, no token, a network error/timeout, or
 *    any non-OK response that isn't a refusal (3xx, 429, 5xx) — the ordinary
 *    queue, replayed automatically on reconnect;
 *  - refused → a non-transient 4xx (e.g. 413), a malformed 2xx body, or an
 *    unexpected thrown error. Enqueued PRE-FAILED (never auto-replayed) so it
 *    survives a tab kill and surfaces on `/m/sync` under "Needs attention" for
 *    a human to retry or delete — never silently dropped.
 *
 * Bounded by PHOTO_TIMEOUT_MS (photoPost.ts) so a dead link can't hang the caller
 * forever.
 */
export interface PhotoUploadOptions {
  /**
   * Caller-minted `clientPhotoId` per photo (same order as `photos`) instead
   * of a fresh one — for a caller that must know the deterministic key (and
   * queue id) a photo will have, e.g. an offline voucher signature whose sign
   * call names its PNG by this id.
   */
  clientPhotoIds?: readonly string[];
}

export async function uploadOrQueuePhotosDetailed(
  photos: PickedPhoto[],
  token: string,
  fields?: Record<string, string>,
  opts: PhotoUploadOptions = {},
): Promise<PhotoUploadResult> {
  if (photos.length === 0) return { urls: [], queued: 0, rejected: [] };

  const ownerId = ownerFromToken(token);

  // Already offline, or no session token to authenticate with → queue
  // everything up front, skip the network round-trips.
  if (!token || (typeof navigator !== 'undefined' && !navigator.onLine)) {
    const parked = await Promise.all(
      photos.map((p, i) => {
        const clientPhotoId = opts.clientPhotoIds?.[i] ?? genId();
        return queuePhoto(p, withPhotoId(fields, clientPhotoId), clientPhotoId, ownerId);
      }),
    );
    // `queuePhoto` never throws (see its own doc), so `queued` only counts
    // what was actually durably parked — a quota failure here is reported in
    // `rejected` (status 0, same as the online path's equivalent failure)
    // instead of being silently swallowed behind an inflated `queued` count.
    const rejected: RejectedPhoto[] = [];
    let queued = 0;
    parked.forEach((ok, i) => {
      if (ok) queued += 1;
      else rejected.push({ photo: photos[i], status: 0 });
    });
    return { urls: [], queued, rejected };
  }

  // A few at a time: serial round-trips made multi-photo submits slow on
  // mobile connections, and a whole burst at once starved every upload.
  const outcomes = await mapLimited(photos, UPLOAD_CONCURRENCY, async (p, i): Promise<Outcome> => {
    // Minted BEFORE the live attempt, not at queue time: an upload the
    // server actually applied but this phone recorded as failed (aborted
    // mid-response, tab killed, timeout) replays under this SAME id, so
    // the server recognises the repeat and dedupes it. See the endpoint's
    // `clientPhotoId` handling in `src/app/api/mobile/photos/route.ts`.
    const clientPhotoId = opts.clientPhotoIds?.[i] ?? genId();
    const sentFields = withPhotoId(fields, clientPhotoId);
    try {
      // FormData construction lives inside this try too: an unexpected
      // throw here (there's no reason to expect one, but "never throws" is
      // this function's whole contract) must land in the same catch as a
      // network failure rather than rejecting the outer `Promise.all` and
      // failing the entire submit.
      const form = new FormData();
      form.append('photo', p.file);
      for (const [key, value] of Object.entries(sentFields)) {
        form.append(key, value);
      }
      // AbortSignal.timeout is Safari/iOS 16+ only — on an older WebView the
      // reference throws a TypeError, which lands in the catch below and
      // shouldQueue treats it as a network failure, so every photo would
      // silently queue forever instead of ever reaching the network. Fall
      // back to no timeout there rather than lose the upload path.
      const res = await postPhotoWithPendingRetry(form, token);
      if (!res.ok) {
        if (isRefused(res.status)) {
          console.error(
            `[photo upload] rejected HTTP ${res.status} for ${p.file.name || 'photo'} — parking under Sync (needs attention)`,
          );
          // Parking itself never throws — if it still can't be parked
          // (e.g. IndexedDB quota), that's already logged inside; either
          // way this photo is reported as rejected with its true status.
          await queuePhotoRefused(p, res.status, sentFields, clientPhotoId, ownerId);
          return { rejected: res.status };
        }
        console.warn(`[photo upload] transient HTTP ${res.status} — queued for replay`);
        const parked = await queuePhoto(p, sentFields, clientPhotoId, ownerId);
        // If parking a "just retry later" photo itself failed, it is NOT
        // actually queued — report it as rejected (with the HTTP status
        // that triggered the queue attempt) so it isn't silently lost.
        return parked ? { queued: true } : { rejected: res.status };
      }
      const json = await res.json().catch(() => null);
      if (json?.success) return { url: json.data as string };
      console.error(
        `[photo upload] malformed response (HTTP ${res.status}) for ${p.file.name || 'photo'} — parking under Sync (needs attention)`,
      );
      await queuePhotoRefused(p, res.status, sentFields, clientPhotoId, ownerId);
      return { rejected: res.status };
    } catch (err) {
      // Connection dropped mid-upload, or our timeout fired — stash it
      // rather than lose the photo.
      if (shouldQueue(err)) {
        const parked = await queuePhoto(p, sentFields, clientPhotoId, ownerId);
        return parked ? { queued: true } : { rejected: 0 };
      }
      console.error(
        `[photo upload] unexpected error for ${p.file.name || 'photo'} — parking under Sync (needs attention)`,
        err,
      );
      await queuePhotoRefused(p, 0, sentFields, clientPhotoId, ownerId);
      return { rejected: 0 };
    }
  });

  const result: PhotoUploadResult = { urls: [], queued: 0, rejected: [] };
  outcomes.forEach((outcome, i) => {
    if ('url' in outcome) result.urls.push(outcome.url);
    else if ('queued' in outcome) result.queued += 1;
    else result.rejected.push({ photo: photos[i], status: outcome.rejected });
  });
  return result;
}

/**
 * Upload picked photos to the generic mobile photo endpoint, queueing any
 * that can't be sent right now (a transient failure) so they survive offline
 * + a page reload, and parking any the server permanently refuses PRE-FAILED
 * so it surfaces on `/m/sync` instead of vanishing. Every caller — including
 * checklist/expense/signature uploads and the detailing page's
 * `handleDelivered`/`handleScopeCompleted` — gets this durable handling for
 * free through this wrapper; reach for {@link uploadOrQueuePhotosDetailed}
 * only where the caller wants to react to a refusal right away (e.g. log it).
 *
 * @returns the public URLs of photos uploaded online this call (may be empty).
 */
export async function uploadOrQueuePhotos(
  photos: PickedPhoto[],
  token: string,
  fields?: Record<string, string>,
): Promise<string[]> {
  return (await uploadOrQueuePhotosDetailed(photos, token, fields)).urls;
}

/**
 * The caller's fields plus this photo's `clientPhotoId` — a NEW object, so the
 * caller's bag is never mutated and the live send and the queued replay carry
 * byte-identical fields. The endpoint keys its dedupe on that id.
 */
function withPhotoId(
  fields: Record<string, string> | undefined,
  clientPhotoId: string,
): Record<string, string> {
  return { ...(fields ?? {}), clientPhotoId };
}

/** Shared envelope shape for a queued photo replay — see `PhotoUploadBody`. */
function photoEnvelope(p: PickedPhoto, fields: Record<string, string>) {
  return {
    blob: p.file,
    fieldName: 'photo',
    fileName: p.file.name || 'photo.jpg',
    fields,
  };
}

/**
 * Enqueue one photo as a multipart-replayable envelope — retried automatically
 * on the next flush. Never throws: a failed IndexedDB write (e.g.
 * `QuotaExceededError`) is logged and reported via the returned boolean
 * instead of rejecting the caller's `Promise.all` — an upload helper must
 * never fail the whole submit just because parking one photo failed.
 *
 * @returns `true` once the photo is durably queued; `false` if it could not be
 * parked at all (logged — the photo is effectively lost at that point).
 */
async function queuePhoto(
  p: PickedPhoto,
  fields: Record<string, string>,
  clientPhotoId: string,
  ownerId: string | null,
): Promise<boolean> {
  try {
    await enqueue({
      id: clientPhotoId,
      ownerId,
      url: '/api/mobile/photos',
      method: 'POST',
      kind: 'mobile-photo',
      createdAt: Date.now(),
      body: photoEnvelope(p, fields),
    });
    return true;
  } catch (err) {
    console.error(`[photo upload] could not park photo ${p.file.name || 'photo'} for replay — LOST`, err);
    return false;
  }
}

/**
 * Enqueue one photo PRE-FAILED — the server (or this phone) could not upload
 * it for a reason retrying won't fix on its own. `flushQueue` skips
 * `failed: true` items, so this is never auto-replayed; it surfaces on
 * `/m/sync` under "Needs attention" for a human to retry (after fixing the
 * photo) or delete. Never throws — see {@link queuePhoto}.
 *
 * @returns `true` once the photo is durably parked; `false` if it could not be
 * parked at all (logged — the photo is effectively lost at that point).
 */
async function queuePhotoRefused(
  p: PickedPhoto,
  status: number,
  fields: Record<string, string>,
  clientPhotoId: string,
  ownerId: string | null,
): Promise<boolean> {
  const now = Date.now();
  try {
    await enqueue(
      {
        id: clientPhotoId,
        ownerId,
        url: '/api/mobile/photos',
        method: 'POST',
        kind: 'mobile-photo',
        createdAt: now,
        body: photoEnvelope(p, fields),
        failed: true,
        attempts: 1,
        retries: 1,
        lastStatus: status,
        lastError: describeRefusal(status),
        lastAttemptAt: now,
      },
      // Pre-failed: `flushQueue` skips `failed: true` items entirely, so
      // this item can never be auto-replayed — no point waking the worker.
      { requestSync: false },
    );
    return true;
  } catch (err) {
    console.error(`[photo upload] could not park refused photo ${p.file.name || 'photo'} — LOST`, err);
    return false;
  }
}

/**
 * Upload picked photos to the generic mobile photo endpoint, attaching each to
 * the given breakdown report id. Returns the public URLs. Offline-tolerant:
 * when offline, there's no session token, or a mid-flight network error or
 * timeout occurs, the photo is queued (with its `reportId`) and replayed on
 * reconnect — see {@link uploadOrQueuePhotos}.
 */
export async function uploadBreakdownPhotos(
  photos: PickedPhoto[],
  reportId: string,
  token: string,
  extra?: Record<string, string>,
): Promise<string[]> {
  return uploadOrQueuePhotos(photos, token, { reportId, ...extra });
}

/**
 * Detailed variant of {@link uploadBreakdownPhotos} — reports queued and
 * refused outcomes so the caller can react (e.g. a diagnostic log) without
 * needing to re-upload; a refused photo is already durably parked under Sync.
 */
export async function uploadBreakdownPhotosDetailed(
  photos: PickedPhoto[],
  reportId: string,
  token: string,
  extra?: Record<string, string>,
): Promise<PhotoUploadResult> {
  return uploadOrQueuePhotosDetailed(photos, token, { reportId, ...extra });
}
