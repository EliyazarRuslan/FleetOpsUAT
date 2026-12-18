/**
 * Keep a job's agreement readable with no signal: the GET payload goes into
 * the persisted query cache and every page image into Cache Storage
 * (`agreement-pages-v1`, kept by the service worker — public/sw.js
 * KNOWN_CACHES). Page URLs carry `?v=<signingId>`, so a replaced agreement
 * never shows an old page; entries of other versions for the job are dropped.
 * Called from the job page when its card says an agreement awaits a signature.
 *
 * Shared phones: every write is tied to the token the work started under —
 * nothing lands in the query cache or Cache Storage after a sign-out or a
 * different user's sign-in.
 */
import type { QueryClient } from '@tanstack/react-query';
import { getMobileToken, mobileApi } from '@/lib/mobile/client';
import { agreementBase } from './agreementOfflineSign';
import type { AgreementSigningView } from './agreementTypes';
import { AGREEMENT_PAGES_CACHE } from '@/lib/offline/agreementPages';

export { AGREEMENT_PAGES_CACHE, clearAgreementPages } from '@/lib/offline/agreementPages';

export const agreementQueryKey = (assignmentId: string) => ['mobile-agreement-signing', assignmentId] as const;

export function fetchSigning(assignmentId: string, signal?: AbortSignal): Promise<AgreementSigningView | null> {
  return mobileApi
    .get<{ signing: AgreementSigningView | null }>(agreementBase(assignmentId), signal)
    .then((data) => data.signing);
}

const cacheAvailable = () => typeof caches !== 'undefined';
const offlineNow = () => typeof navigator !== 'undefined' && navigator.onLine === false;
/** Same session as when the work started (no sign-out / user switch since). */
const sameSession = (token: string | null) => token !== null && getMobileToken() === token;

export const PAGE_FETCH_TIMEOUT_MS = 20_000;

async function fetchImage(url: string, token: string | null): Promise<Response> {
  // No AbortSignal.timeout: older iOS Safari.
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), PAGE_FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      cache: 'no-store',
      signal: ctrl.signal,
    });
    if (!res.ok) throw new Error(`Page image ${res.status}`);
    return res;
  } finally {
    clearTimeout(timer);
  }
}

async function openPages(): Promise<Cache | null> {
  if (!cacheAvailable()) return null;
  try {
    return await caches.open(AGREEMENT_PAGES_CACHE);
  } catch (err) {
    console.error('[agreement-signing] page cache unavailable', err);
    return null;
  }
}

async function cachedPage(cache: Cache | null, url: string): Promise<Response | null> {
  if (!cache) return null;
  try {
    return (await cache.match(url)) ?? null;
  } catch (err) {
    console.error('[agreement-signing] page cache read failed', err);
    return null;
  }
}

/** Best effort: a page that cannot be kept is still shown. */
async function keepPage(cache: Cache | null, url: string, res: Response, token: string | null): Promise<boolean> {
  if (!cache || !sameSession(token)) return false;
  try {
    await cache.put(url, res);
    return true;
  } catch (err) {
    console.error('[agreement-signing] could not keep the page offline', url, err);
    return false;
  }
}

/** A page image: from the offline copy, else fetched once (and kept). Throws when neither works. */
export async function loadPageImage(url: string): Promise<Blob> {
  const token = getMobileToken();
  const cache = await openPages();
  const hit = await cachedPage(cache, url);
  if (hit) return hit.blob();
  const res = await fetchImage(url, token);
  await keepPage(cache, url, res.clone(), token);
  return res.blob();
}

/** Drop cached pages of this job that belong to another agreement version. */
async function dropOtherVersions(cache: Cache, view: AgreementSigningView, assignmentId: string) {
  const prefix = `${agreementBase(assignmentId)}/pages/`;
  const keep = new Set(view.pageImageUrls.map((u) => new URL(u, location.origin).href));
  for (const req of await cache.keys()) {
    const href = new URL(req.url, location.origin);
    if (href.pathname.startsWith(prefix) && !keep.has(href.href)) await cache.delete(req);
  }
}

export interface PrefetchResult { pages: number; stored: number }

async function storePages(view: AgreementSigningView, assignmentId: string, token: string): Promise<number> {
  const cache = await openPages();
  if (!cache) return 0;
  let stored = 0;
  try {
    await dropOtherVersions(cache, view, assignmentId);
  } catch (err) {
    console.error('[agreement-signing] could not drop old pages', err);
  }
  for (const url of view.pageImageUrls) {
    if (!sameSession(token)) break;
    if (await cachedPage(cache, url)) {
      stored += 1;
      continue;
    }
    try {
      if (await keepPage(cache, url, await fetchImage(url, token), token)) stored += 1;
    } catch (err) {
      console.error('[agreement-signing] page prefetch failed', url, err);
    }
  }
  return stored;
}

/**
 * Fetch the agreement and store every page. Never throws (logs instead):
 * this runs in the background of the job page. Null when offline, signed
 * out, nothing to sign, or the payload could not be fetched. The payload goes
 * into the query cache only on success — a failed background fetch never
 * turns a saved agreement into an error (which would drop it from the
 * persisted cache).
 */
/**
 * Keeps an already-read view's page images for offline signing. For screens
 * that read the agreement themselves (the rentals lane). Online, same session only.
 */
export async function prefetchSigningPages(view: AgreementSigningView, assignmentId: string): Promise<number> {
  const token = getMobileToken();
  if (!token || offlineNow()) return 0;
  return storePages(view, assignmentId, token);
}

export async function prefetchSigning(assignmentId: string, queryClient?: QueryClient): Promise<PrefetchResult | null> {
  const token = getMobileToken();
  if (!token || offlineNow()) return null;
  let view: AgreementSigningView | null;
  try {
    view = await fetchSigning(assignmentId);
  } catch (err) {
    console.error('[agreement-signing] prefetch failed', err);
    return null;
  }
  if (!sameSession(token)) return null;
  queryClient?.setQueryData(agreementQueryKey(assignmentId), view);
  if (!view) return null;
  return { pages: view.pageImageUrls.length, stored: await storePages(view, assignmentId, token) };
}
