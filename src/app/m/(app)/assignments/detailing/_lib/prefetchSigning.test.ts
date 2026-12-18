/** @vitest-environment jsdom */
import { QueryClient } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { agreementView, fakeCaches } from './agreementTestKit';

const m = vi.hoisted(() => ({ get: vi.fn() }));

vi.mock('@/lib/mobile/client', async (orig) => ({
  ...(await orig<object>()),
  mobileApi: { get: (...a: unknown[]) => m.get(...a) },
  getMobileToken: () => 'tok',
}));
vi.mock('@/lib/offline/useOfflineQueue', () => ({ requestImmediateFlush: vi.fn() }));

import { AGREEMENT_PAGES_CACHE, agreementQueryKey, loadPageImage, prefetchSigning } from './prefetchSigning';

const caches = fakeCaches();
const fetchMock = vi.fn();
const bucket = () => caches.store.get(AGREEMENT_PAGES_CACHE) ?? new Map();
const abs = (u: string) => new URL(u, location.origin).href;

beforeEach(() => {
  caches.install();
  fetchMock.mockImplementation(async (url: string) => new Response(`img:${url}`, { status: 200 }));
  vi.stubGlobal('fetch', fetchMock);
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  caches.uninstall();
  caches.store.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  m.get.mockReset();
  fetchMock.mockReset();
});

describe('prefetchSigning', () => {
  it('stores the payload in the query cache and every page in Cache Storage, with the token', async () => {
    const view = agreementView();
    m.get.mockResolvedValue({ signing: view });
    const qc = new QueryClient();
    await expect(prefetchSigning('7', qc)).resolves.toEqual({ pages: 2, stored: 2 });
    expect(m.get).toHaveBeenCalledWith('/api/mobile/assignments/7/agreement-signing', expect.anything());
    expect(qc.getQueryData(agreementQueryKey('7'))).toEqual(view);
    expect([...bucket().keys()]).toEqual(view.pageImageUrls.map(abs));
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ headers: { Authorization: 'Bearer tok' } });
  });

  it('skips pages already stored and drops pages of an older version of this job only', async () => {
    const view = agreementView();
    const old = '/api/mobile/assignments/7/agreement-signing/pages/1?v=s0';
    const otherJob = '/api/mobile/assignments/8/agreement-signing/pages/1?v=s9';
    m.get.mockResolvedValue({ signing: view });
    const c = await globalThis.caches.open(AGREEMENT_PAGES_CACHE);
    await c.put(view.pageImageUrls[0], new Response('cached'));
    await c.put(old, new Response('old'));
    await c.put(otherJob, new Response('other'));
    await expect(prefetchSigning('7')).resolves.toEqual({ pages: 2, stored: 2 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(bucket().has(abs(old))).toBe(false);
    expect(bucket().has(abs(otherJob))).toBe(true);
  });

  it('counts only the pages it could store when one fails', async () => {
    m.get.mockResolvedValue({ signing: agreementView() });
    fetchMock.mockImplementation(async (url: string) =>
      url.includes('pages/2') ? new Response('', { status: 500 }) : new Response('ok'));
    await expect(prefetchSigning('7')).resolves.toEqual({ pages: 2, stored: 1 });
    expect(console.error).toHaveBeenCalledWith('[agreement-signing] page prefetch failed', expect.any(String), expect.any(Error));
  });

  it('returns null without throwing when there is nothing to sign or the fetch fails', async () => {
    m.get.mockResolvedValueOnce({ signing: null });
    await expect(prefetchSigning('7')).resolves.toBeNull();
    m.get.mockRejectedValueOnce(new Error('offline'));
    await expect(prefetchSigning('7')).resolves.toBeNull();
    expect(console.error).toHaveBeenCalledWith('[agreement-signing] prefetch failed', expect.any(Error));
  });

  it('reports zero stored when Cache Storage is missing', async () => {
    caches.uninstall();
    m.get.mockResolvedValue({ signing: agreementView() });
    await expect(prefetchSigning('7')).resolves.toEqual({ pages: 2, stored: 0 });
  });
});

describe('loadPageImage', () => {
  const url = '/api/mobile/assignments/7/agreement-signing/pages/1?v=s1';

  it('serves the stored copy with no network', async () => {
    const c = await globalThis.caches.open(AGREEMENT_PAGES_CACHE);
    await c.put(url, new Response('stored'));
    expect(await (await loadPageImage(url)).text()).toBe('stored');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('fetches and keeps a page it does not have', async () => {
    expect(await (await loadPageImage(url)).text()).toBe(`img:${url}`);
    expect(bucket().has(abs(url))).toBe(true);
  });

  it('throws when the page is neither stored nor reachable', async () => {
    caches.uninstall();
    fetchMock.mockResolvedValue(new Response('', { status: 404 }));
    await expect(loadPageImage(url)).rejects.toThrow('Page image 404');
  });
});
