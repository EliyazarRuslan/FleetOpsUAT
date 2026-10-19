import { afterEach, describe, expect, it, vi } from 'vitest';
import { VendorApiError, authRedirectFor, newIdempotencyKey, parseRetryAfter, vendorApi } from './client';

function jsonResponse(body: unknown, init: ResponseInit = {}) {
  return new Response(JSON.stringify(body), {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(init.headers ?? {}) },
  });
}

afterEach(() => vi.unstubAllGlobals());

function stubFetch(res: Response | (() => Response)) {
  const fn = vi.fn(async () => (typeof res === 'function' ? res() : res));
  vi.stubGlobal('fetch', fn);
  return fn;
}

describe('vendorApi.get', () => {
  it('fetches same-origin and unwraps the data envelope', async () => {
    const fetchFn = stubFetch(jsonResponse({ success: true, data: { a: 1 } }));
    await expect(vendorApi.get<{ a: number }>('/api/vendor/x')).resolves.toEqual({ a: 1 });
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/vendor/x');
    expect(init.method).toBe('GET');
    expect(init.credentials).toBe('same-origin');
  });

  it('throws a typed 401 error with the server message', async () => {
    stubFetch(jsonResponse({ success: false, error: 'Not signed in' }, { status: 401 }));
    const err = await vendorApi.get('/api/vendor/x').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(VendorApiError);
    expect(err).toMatchObject({ status: 401, message: 'Not signed in' });
  });

  it('falls back to a generic message when the error body is not JSON', async () => {
    stubFetch(new Response('<html>', { status: 502 }));
    await expect(vendorApi.get('/x')).rejects.toMatchObject({ status: 502, message: 'Something went wrong. Try again.' });
  });

  it('maps a network failure to status 0', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
    await expect(vendorApi.get('/x')).rejects.toMatchObject({ status: 0 });
  });
});

describe('vendorApi.send', () => {
  it('sends JSON with the Idempotency-Key header when given', async () => {
    const fetchFn = stubFetch(jsonResponse({ success: true }));
    await vendorApi.send('POST', '/api/vendor/q', { n: 1 }, { idempotencyKey: 'k-1' });
    const init = (fetchFn.mock.calls[0] as unknown as [string, RequestInit])[1];
    const headers = init.headers as Record<string, string>;
    expect(init.method).toBe('POST');
    expect(init.credentials).toBe('same-origin');
    expect(headers['Content-Type']).toBe('application/json');
    expect(headers['Idempotency-Key']).toBe('k-1');
    expect(init.body).toBe('{"n":1}');
  });

  it('omits the header when no key is given', async () => {
    const fetchFn = stubFetch(jsonResponse({ success: true }));
    await vendorApi.send('POST', '/api/vendor/auth/logout', null);
    const headers = (fetchFn.mock.calls[0] as unknown as [string, RequestInit])[1].headers as Record<string, string>;
    expect(headers['Idempotency-Key']).toBeUndefined();
  });

  it('carries problems and Retry-After on the error', async () => {
    stubFetch(jsonResponse({ success: false, error: 'Password does not meet the rules', problems: ['At least 12 characters'] }, { status: 400 }));
    await expect(vendorApi.send('POST', '/p', {})).rejects.toMatchObject({ status: 400, problems: ['At least 12 characters'] });

    stubFetch(jsonResponse({ success: false, error: 'Too many login attempts. Try again later.' }, { status: 429, headers: { 'Retry-After': '300' } }));
    await expect(vendorApi.send('POST', '/l', {})).rejects.toMatchObject({ status: 429, retryAfterSeconds: 300 });
  });
});

describe('parseRetryAfter', () => {
  it('reads delta-seconds and HTTP dates', () => {
    expect(parseRetryAfter('120')).toBe(120);
    const now = Date.parse('2026-10-19T10:00:00Z');
    expect(parseRetryAfter('Mon, 19 Oct 2026 10:02:00 GMT', now)).toBe(120);
    expect(parseRetryAfter(null)).toBeUndefined();
    expect(parseRetryAfter('soon')).toBeUndefined();
  });
});

describe('authRedirectFor', () => {
  it('routes 401 to login and the password-change 403 to the password page', () => {
    expect(authRedirectFor(new VendorApiError(401, 'Not signed in'))).toBe('/v/login');
    expect(authRedirectFor(new VendorApiError(403, 'Password change required'))).toBe('/v/password');
    expect(authRedirectFor(new VendorApiError(403, 'Forbidden'))).toBeNull();
    expect(authRedirectFor(new Error('x'))).toBeNull();
  });
});

it('newIdempotencyKey returns distinct UUIDs', () => {
  const a = newIdempotencyKey();
  expect(a).toMatch(/^[0-9a-f-]{36}$/);
  expect(newIdempotencyKey()).not.toBe(a);
});

describe('vendorApi.list', () => {
  it('returns rows with meta.total', async () => {
    stubFetch(jsonResponse({ success: true, data: [{ id: 1 }, { id: 2 }], meta: { total: 72, page: 1, limit: 50 } }));
    await expect(vendorApi.list<{ id: number }>('/api/vendor/jobs')).resolves.toEqual({ rows: [{ id: 1 }, { id: 2 }], total: 72 });
  });

  it('falls back to the row count without meta', async () => {
    stubFetch(jsonResponse({ success: true, data: [{ id: 1 }] }));
    await expect(vendorApi.list('/x')).resolves.toEqual({ rows: [{ id: 1 }], total: 1 });
  });
});
