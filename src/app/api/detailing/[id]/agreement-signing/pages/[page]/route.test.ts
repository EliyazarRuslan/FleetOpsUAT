import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthError, getRequest, h, params, resetHarness } from '@/server/agreementSigning/testing/routeHarness';

vi.mock('@/lib/auth', async () => (await import('@/server/agreementSigning/testing/routeHarness')).harnessModule('auth'));
vi.mock('@/server/accessControl', async () => (await import('@/server/agreementSigning/testing/routeHarness')).harnessModule('access'));
vi.mock('@/lib/db', async () => (await import('@/server/agreementSigning/testing/routeHarness')).harnessModule('db'));
vi.mock('@/server/agreementSigning/schema', async () => (await import('@/server/agreementSigning/testing/routeHarness')).harnessModule('schema'));
vi.mock('@/server/agreementSigning/store', async () => (await import('@/server/agreementSigning/testing/routeHarness')).harnessModule('store'));
vi.mock('@/server/agreementSigning/pageImages', async () => (await import('@/server/agreementSigning/testing/routeHarness')).harnessModule('pageImages'));

import { GET } from './route';

const page = (n: string) => params({ page: n });
beforeEach(() => {
  resetHarness();
  h.getPageImage.mockResolvedValue(Buffer.from([0xff, 0xd8, 0xff]));
});

describe('GET agreement-signing/pages/[page]', () => {
  it('404s when the feature is off or not installed', async () => {
    h.ready.mockResolvedValue(false);
    expect((await GET(getRequest(), page('1'))).status).toBe(404);
  });

  it('needs detailing view access', async () => {
    h.requireModuleView.mockRejectedValue(new AuthError('Not authenticated', 401));
    expect((await GET(getRequest(), page('1'))).status).toBe(401);
  });

  it('does not cache an unversioned page URL', async () => {
    const res = await GET(getRequest(), page('1'));
    expect(res.headers.get('cache-control')).toBe('private, no-store');
  });

  it('rejects stale versions before reading the replacement image', async () => {
    const res = await GET(getRequest('?v=old'), page('1'));
    expect(res.status).toBe(404);
    expect(h.getPageImage).not.toHaveBeenCalled();
  });

  it('serves the one-based page as a private JPEG', async () => {
    const res = await GET(getRequest('?v=sig1'), page('2'));
    expect(res.status).toBe(200);
    expect(h.getReadPool).toHaveBeenCalledOnce();
    expect(h.getPool).not.toHaveBeenCalled();
    expect(res.headers.get('content-type')).toBe('image/jpeg');
    expect(res.headers.get('cache-control')).toBe('private, max-age=300');
    expect(h.getPageImage).toHaveBeenCalledWith('sig1', 2);
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(new Uint8Array([0xff, 0xd8, 0xff]));
  });

  it.each(['0', '3', '-1', '1.5', 'abc', '01'])('404s on page %s', async n => {
    expect((await GET(getRequest(), page(n))).status).toBe(404);
    expect(h.getPageImage).not.toHaveBeenCalled();
  });
});
