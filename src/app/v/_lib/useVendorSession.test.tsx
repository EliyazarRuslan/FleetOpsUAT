/** @vitest-environment jsdom */
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { VendorApiError } from '@/lib/vendorPortal/client';
import { useVendorSession } from './useVendorSession';
import { createVendorQueryClient, shouldRetryVendorQuery } from './vendorQueryClient';

const ME = { displayName: 'Ali', username: 'ali@shop.sg', mustChangePassword: false, vendorName: 'Ali Motors' };

function respond(status: number, body: unknown) {
  const fn = vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }));
  vi.stubGlobal('fetch', fn);
  return fn;
}

function renderSession(onRedirect = vi.fn()) {
  const client = createVendorQueryClient(onRedirect);
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return { ...renderHook(() => useVendorSession(), { wrapper }), client, onRedirect };
}

afterEach(() => vi.unstubAllGlobals());

describe('useVendorSession', () => {
  it('starts loading then becomes ready', async () => {
    respond(200, { success: true, data: ME });
    const { result } = renderSession();
    expect(result.current.status).toBe('loading');
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(result.current.me?.vendorName).toBe('Ali Motors');
  });

  it('reports must-change when the password must be changed', async () => {
    respond(200, { success: true, data: { ...ME, mustChangePassword: true } });
    const { result } = renderSession();
    await waitFor(() => expect(result.current.status).toBe('must-change'));
  });

  it('maps 401 to anonymous without retrying or redirecting', async () => {
    const fetchFn = respond(401, { success: false, error: 'Not signed in' });
    const { result, onRedirect } = renderSession();
    await waitFor(() => expect(result.current.status).toBe('anonymous'));
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(onRedirect).not.toHaveBeenCalled();
  });
});

describe('vendor query client', () => {
  it('redirects on 401 / password-change 403 unless the query opts out', async () => {
    const onRedirect = vi.fn();
    const client = createVendorQueryClient(onRedirect);
    const fail = (err: Error) => () => Promise.reject(err);
    await client.fetchQuery({ queryKey: ['a'], queryFn: fail(new VendorApiError(401, 'Not signed in')) }).catch(() => undefined);
    await client.fetchQuery({ queryKey: ['b'], queryFn: fail(new VendorApiError(403, 'Password change required')) }).catch(() => undefined);
    await client
      .fetchQuery({ queryKey: ['c'], queryFn: fail(new VendorApiError(401, 'x')), meta: { authRedirect: false } })
      .catch(() => undefined);
    expect(onRedirect.mock.calls).toEqual([['/v/login'], ['/v/password']]);
  });

  it('never retries client errors', () => {
    expect(shouldRetryVendorQuery(0, new VendorApiError(404, 'Not found'))).toBe(false);
    expect(shouldRetryVendorQuery(0, new VendorApiError(503, 'down'))).toBe(true);
    expect(shouldRetryVendorQuery(1, new VendorApiError(503, 'down'))).toBe(false);
  });
});
