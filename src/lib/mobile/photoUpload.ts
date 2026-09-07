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
 * Upload picked photos to the generic mobile photo endpoint, queueing any that
 * can't be sent right now so they survive offline + a page reload.
 *
 * Online path (identical to the previous behaviour): POST each resized blob as
 * multipart `photo` (+ optional sibling `fields`) and collect the returned
 * public URLs, bounded by {@link PHOTO_TIMEOUT_MS} so a dead link can't hang
 * the caller forever. Individual HTTP failures are skipped.
 *
 * Offline path: when `navigator.onLine` is false up front, there is no
 * session token (nothing to authenticate the upload with — the queue replays
 * with whatever token is current later), OR a fetch throws a network error or
 * times out mid-flight, the photo is ENQUEUED as a `PhotoUploadBody` envelope
 * (the Blob persists in IndexedDB across reloads) instead of being lost or
 * sent unauthenticated. Queued photos contribute no URL to the return value —
 * the caller's record is created without them and the queued upload replays
 * on reconnect.
 *
 * @returns the public URLs of photos uploaded online this call (may be empty).
 */
export async function uploadOrQueuePhotos(
  photos: PickedPhoto[],
  token: string,
  fields?: Record<string, string>,
): Promise<string[]> {
  if (photos.length === 0) return [];

  // Already offline, or no session token to authenticate with → queue
  // everything up front, skip the network round-trips.
  if (!token || (typeof navigator !== 'undefined' && !navigator.onLine)) {
    await Promise.all(photos.map((p) => queuePhoto(p, fields)));
    return [];
  }

  // Concurrent uploads — serial round-trips made multi-photo submits slow on
  // mobile connections.
  const results = await Promise.all(
    photos.map(async (p) => {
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
          console.error(`[photo upload] rejected HTTP ${res.status} for ${p.file.name || 'photo'} — not queued`);
          return null;
        }
        const json = await res.json().catch(() => null);
        return json?.success ? (json.data as string) : null;
      } catch (err) {
        // Connection dropped mid-upload, or our timeout fired — stash it
        // rather than lose the photo.
        if (shouldQueue(err)) {
          await queuePhoto(p, fields);
        }
        return null;
      }
    }),
  );
  return results.filter((u): u is string => u !== null);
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
