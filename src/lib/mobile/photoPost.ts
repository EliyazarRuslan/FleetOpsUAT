// The live POST behind uploadOrQueuePhotosDetailed: one request per attempt,
// each with its own timeout, plus short bounded retries while the server says
// a vehicle-condition photo's condition / mark has not synced yet.

/** Bound on one upload request — a dead link can't hang the caller. */
export const PHOTO_TIMEOUT_MS = 90_000;

/**
 * Live retries (ms) for a vehicle-condition photo the server answers 503
 * PENDING: it was picked for a mark whose condition autosave
 * (~1.2 s debounce) has not landed yet. Short and bounded — after them the
 * photo is queued like any transient failure, never refused.
 */
export const PENDING_RETRY_DELAYS_MS = [1_500, 3_000, 5_000] as const;

async function isPendingCondition(res: Response): Promise<boolean> {
  if (res.status !== 503) return false;
  const body = await res.clone().json().catch(() => null) as { code?: unknown } | null;
  return body?.code === 'PENDING';
}

/** One POST per attempt, each with its own timeout signal. */
export async function postPhotoWithPendingRetry(form: FormData, token: string, delays: readonly number[] = PENDING_RETRY_DELAYS_MS): Promise<Response> {
  for (let attempt = 0; ; attempt += 1) {
    // AbortSignal.timeout is Safari/iOS 16+ only — on an older WebView the
    // reference throws a TypeError, which lands in the caller's catch and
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
    if (attempt >= delays.length || !(await isPendingCondition(res))) return res;
    await new Promise((r) => setTimeout(r, delays[attempt]));
  }
}
