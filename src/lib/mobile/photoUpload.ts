import { enqueue } from '@/lib/offline/queue';
import { genId } from '@/lib/mobile/client';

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

/**
 * Photo/video POSTs get a generous ceiling — clips can be large — but never
 * hang forever.
 */
const PHOTO_TIMEOUT_MS = 90_000;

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
 * 429 (rate limit) is excluded: that's transient and worth retrying. Every
 * other non-OK status (3xx, 429, 5xx) is treated as transient and queued for
 * replay like a network error — fail-safe, so an unrecognised status never
 * silently loses a photo.
 */
function isRefused(status: number): boolean {
  return status >= 400 && status < 500 && status !== 429;
}

/** Short reason phrase — feeds both {@link describeRefusal} and {@link rejectedPhotoMessage}. */
function refusalReason(status: number): string {
  if (status === 413) return 'too large';
  if (status === 415) return 'unsupported file type';
  if (status === 0) return 'a problem on this phone';
  if (status >= 200 && status < 300) return 'an unreadable response';
  return `HTTP ${status}`;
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
 * error banner — e.g. "2 photos were refused by the server (too large). They
 * are kept under Sync — retry or delete them there." The reason is taken from
 * the FIRST item; a mixed-reason batch is rare and a banner only needs one.
 */
export function rejectedPhotoMessage(rejected: RejectedPhoto[]): string {
  if (rejected.length === 0) return '';
  const n = rejected.length;
  const reason = refusalReason(rejected[0].status);
  return `${n} photo${n === 1 ? ' was' : 's were'} refused by the server (${reason}). They are kept under Sync — retry or delete ${n === 1 ? 'it' : 'them'} there.`;
}

type Outcome = { url: string } | { queued: true } | { rejected: number };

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
 * Bounded by {@link PHOTO_TIMEOUT_MS} so a dead link can't hang the caller
 * forever.
 */
export async function uploadOrQueuePhotosDetailed(
  photos: PickedPhoto[],
  token: string,
  fields?: Record<string, string>,
): Promise<PhotoUploadResult> {
  if (photos.length === 0) return { urls: [], queued: 0, rejected: [] };

  // Already offline, or no session token to authenticate with → queue
  // everything up front, skip the network round-trips.
  if (!token || (typeof navigator !== 'undefined' && !navigator.onLine)) {
    await Promise.all(photos.map((p) => queuePhoto(p, fields)));
    return { urls: [], queued: photos.length, rejected: [] };
  }

  // Concurrent uploads — serial round-trips made multi-photo submits slow on
  // mobile connections.
  const outcomes = await Promise.all(
    photos.map(async (p): Promise<Outcome> => {
      const form = new FormData();
      form.append('photo', p.file);
      for (const [key, value] of Object.entries(fields ?? {})) {
        form.append(key, value);
      }
      try {
        // AbortSignal.timeout is Safari/iOS 16+ only — on an older WebView the
        // reference throws a TypeError, which lands in the catch below and
        // shouldQueue treats it as a network failure, so every photo would
        // silently queue forever instead of ever reaching the network. Fall
        // back to no timeout there rather than lose the upload path.
        const signal =
          typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
            ? AbortSignal.timeout(PHOTO_TIMEOUT_MS)
            : undefined;
        const res = await fetch('/api/mobile/photos', {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
          body: form,
          signal,
        });
        if (!res.ok) {
          if (isRefused(res.status)) {
            console.error(
              `[photo upload] rejected HTTP ${res.status} for ${p.file.name || 'photo'} — parked under Sync (needs attention)`,
            );
            await queuePhotoRefused(p, res.status, fields);
            return { rejected: res.status };
          }
          console.warn(`[photo upload] transient HTTP ${res.status} — queued for replay`);
          await queuePhoto(p, fields);
          return { queued: true };
        }
        const json = await res.json().catch(() => null);
        if (json?.success) return { url: json.data as string };
        console.error(
          `[photo upload] malformed response (HTTP ${res.status}) for ${p.file.name || 'photo'} — parked under Sync (needs attention)`,
        );
        await queuePhotoRefused(p, res.status, fields);
        return { rejected: res.status };
      } catch (err) {
        // Connection dropped mid-upload, or our timeout fired — stash it
        // rather than lose the photo.
        if (shouldQueue(err)) {
          await queuePhoto(p, fields);
          return { queued: true };
        }
        console.error(
          `[photo upload] unexpected error for ${p.file.name || 'photo'} — parked under Sync (needs attention)`,
          err,
        );
        await queuePhotoRefused(p, 0, fields);
        return { rejected: 0 };
      }
    }),
  );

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

/** Shared envelope shape for a queued photo replay — see `PhotoUploadBody`. */
function photoEnvelope(p: PickedPhoto, fields?: Record<string, string>) {
  return {
    blob: p.file,
    fieldName: 'photo',
    fileName: p.file.name || 'photo.jpg',
    ...(fields ? { fields } : {}),
  };
}

/** Enqueue one photo as a multipart-replayable envelope — retried automatically on the next flush. */
async function queuePhoto(p: PickedPhoto, fields?: Record<string, string>): Promise<void> {
  await enqueue({
    id: genId(),
    url: '/api/mobile/photos',
    method: 'POST',
    kind: 'mobile-photo',
    createdAt: Date.now(),
    body: photoEnvelope(p, fields),
  });
}

/**
 * Enqueue one photo PRE-FAILED — the server (or this phone) could not upload
 * it for a reason retrying won't fix on its own. `flushQueue` skips
 * `failed: true` items, so this is never auto-replayed; it surfaces on
 * `/m/sync` under "Needs attention" for a human to retry (after fixing the
 * photo) or delete.
 */
async function queuePhotoRefused(
  p: PickedPhoto,
  status: number,
  fields?: Record<string, string>,
): Promise<void> {
  const now = Date.now();
  await enqueue({
    id: genId(),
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
  });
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
