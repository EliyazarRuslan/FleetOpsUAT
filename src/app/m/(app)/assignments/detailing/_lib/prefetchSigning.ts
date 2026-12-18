/**
 * Keep a job's agreement readable with no signal: the GET payload goes into
 * the persisted query cache and every page image into Cache Storage
 * (`agreement-pages-v1`, kept by the service worker — public/sw.js
 * KNOWN_CACHES). Page URLs carry `?v=<signingId>`, so a replaced agreement
 * never shows an old page; entries of other versions for the job are dropped.
 * Called from the job page when its card says an agreement awaits a signature.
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

async function fetchImage(url: string): Promise<Response> {
  const token = getMobileToken();
  const res = await fetch(url, { headers: token ? { Authorization: `Bearer ${token}` } : undefined, cache: 'no-store' });
  if (!res.ok) throw new Error(`Page image ${res.status}`);
  return res;
}

/** A page image: from the offline copy, else fetched (and kept). Throws when neither works. */
export async function loadPageImage(url: string): Promise<Blob> {
  if (cacheAvailable()) {
    try {
      const cache = await caches.open(AGREEMENT_PAGES_CACHE);
      const hit = await cache.match(url);
      if (hit) return await hit.blob();
      const res = await fetchImage(url);
      await cache.put(url, res.clone());
      return await res.blob();
    } catch (err) {
      console.error('[agreement-signing] page cache unavailable', err);
    }
  }
  return (await fetchImage(url)).blob();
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

/**
 * Fetch the agreement and store every page. Never throws (logs instead):
 * this runs in the background of the job page. Null when there is nothing to
 * sign or the payload could not be fetched.
 */
export async function prefetchSigning(assignmentId: string, queryClient?: QueryClient): Promise<PrefetchResult | null> {
  let view: AgreementSigningView | null;
  try {
    view = queryClient
      ? await queryClient.fetchQuery({ queryKey: agreementQueryKey(assignmentId), queryFn: ({ signal }) => fetchSigning(assignmentId, signal) })
      : await fetchSigning(assignmentId);
  } catch (err) {
    console.error('[agreement-signing] prefetch failed', err);
    return null;
  }
  if (!view || !cacheAvailable()) return view ? { pages: view.pageImageUrls.length, stored: 0 } : null;
  let stored = 0;
  try {
    const cache = await caches.open(AGREEMENT_PAGES_CACHE);
    await dropOtherVersions(cache, view, assignmentId);
    for (const url of view.pageImageUrls) {
      if (await cache.match(url)) {
        stored += 1;
        continue;
      }
      try {
        await cache.put(url, await fetchImage(url));
        stored += 1;
      } catch (err) {
        console.error('[agreement-signing] page prefetch failed', url, err);
      }
    }
  } catch (err) {
    console.error('[agreement-signing] page cache unavailable', err);
  }
  return { pages: view.pageImageUrls.length, stored };
}
