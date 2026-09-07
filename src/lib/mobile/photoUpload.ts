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

/** Server answers worth retrying later — queued for replay instead of dropped. */
const TRANSIENT_STATUSES = new Set([429, 500, 502, 503, 504]);

export interface RejectedPhoto {
  photo: PickedPhoto;
  /** HTTP status the server answered with (a non-transient 4xx such as 413). */
  status: number;
}

export interface PhotoUploadResult {
  /** Public URLs of photos uploaded now. */
  urls: string[];
  /** Photos parked in the offline queue (offline, no token, network error, timeout, or transient 5xx/429). */
  queued: number;
  /** Photos the server refused with a non-transient 4xx. Keep them in the form so the runner can act. */
  rejected: RejectedPhoto[];
}

type Outcome = { url: string } | { queued: true } | { rejected: number };

/**
 * Upload picked photos to the generic mobile photo endpoint, queueing any that
 * can't be sent right now so they survive offline + a page reload, and
 * reporting any that the server permanently refused so the caller can keep
 * them in the form instead of silently dropping them.
 *
 * Online path: POST each resized blob as multipart `photo` (+ optional
 * sibling `fields`) and collect the returned public URLs, bounded by
 * {@link PHOTO_TIMEOUT_MS} so a dead link can't hang the caller forever.
 * A transient HTTP failure (429, or 5xx in {@link TRANSIENT_STATUSES}) is
 * queued for replay like a network error; any other non-OK status (e.g. 413
 * payload-too-large, 415 unsupported type) is reported in `rejected` instead
 * of being queued or silently skipped.
 *
 * Offline path: when `navigator.onLine` is false up front, there is no
 * session token (nothing to authenticate the upload with — the queue replays
 * with whatever token is current later), OR a fetch throws a network error or
 * times out mid-flight, the photo is ENQUEUED as a `PhotoUploadBody` envelope
 * (the Blob persists in IndexedDB across reloads) instead of being lost or
 * sent unauthenticated.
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
          if (TRANSIENT_STATUSES.has(res.status)) {
            console.warn(`[photo upload] transient HTTP ${res.status} — queued for replay`);
            await queuePhoto(p, fields);
            return { queued: true };
          }
          console.error(`[photo upload] rejected HTTP ${res.status} for ${p.file.name || 'photo'} — not queued`);
          return { rejected: res.status };
        }
        const json = await res.json().catch(() => null);
        if (json?.success) return { url: json.data as string };
        console.error(`[photo upload] malformed response for ${p.file.name || 'photo'} — not queued`);
        return { rejected: res.status };
      } catch (err) {
        // Connection dropped mid-upload, or our timeout fired — stash it
        // rather than lose the photo.
        if (shouldQueue(err)) {
          await queuePhoto(p, fields);
          return { queued: true };
        }
        console.error(`[photo upload] unexpected error for ${p.file.name || 'photo'} — not queued`, err);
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
 * Upload picked photos to the generic mobile photo endpoint, queueing any that
 * can't be sent right now so they survive offline + a page reload.
 *
 * Back-compat: URLs only. Prefer {@link uploadOrQueuePhotosDetailed} where the
 * form can keep rejected picks instead of silently losing them.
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

/** Enqueue one photo as a multipart-replayable envelope. */
async function queuePhoto(p: PickedPhoto, fields?: Record<string, string>): Promise<void> {
  await enqueue({
    id: genId(),
    url: '/api/mobile/photos',
    method: 'POST',
    kind: 'mobile-photo',
    createdAt: Date.now(),
    body: {
      blob: p.file,
      fieldName: 'photo',
      fileName: p.file.name || 'photo.jpg',
      ...(fields ? { fields } : {}),
    },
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
 * rejected outcomes so the caller can keep refused photos in the form.
 */
export async function uploadBreakdownPhotosDetailed(
  photos: PickedPhoto[],
  reportId: string,
  token: string,
  extra?: Record<string, string>,
): Promise<PhotoUploadResult> {
  return uploadOrQueuePhotosDetailed(photos, token, { reportId, ...extra });
}
