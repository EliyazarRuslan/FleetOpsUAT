import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';

// The proxy only needs verifyToken; keep mssql / db out of this test.
vi.mock('@/lib/auth', () => ({ verifyToken: vi.fn(async () => null) }));

import { proxy } from './proxy';

const PUBLIC_HOST = 'fleetops-m.goldbell.com.sg';

function get(path: string, headers: Record<string, string> = {}) {
  return new NextRequest(`http://10.88.0.69:4010${path}`, { headers });
}
const viaProxy = { 'x-forwarded-host': PUBLIC_HOST, 'x-forwarded-proto': 'https' };

describe('proxy — public mobile host gating', () => {
  beforeEach(() => {
    process.env.MOBILE_PUBLIC_HOSTS = PUBLIC_HOST;
  });
  afterEach(() => {
    delete process.env.MOBILE_PUBLIC_HOSTS;
  });

  it('404s dashboard pages on the public host', async () => {
    const res = await proxy(get('/settings', viaProxy));
    expect(res.status).toBe(404);
  });

  it('404s with the JSON envelope for non-mobile APIs on the public host', async () => {
    const res = await proxy(get('/api/settings/users', viaProxy));
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ success: false, error: 'Not found' });
  });

  it('404s the legacy mobile password endpoint on the public host', async () => {
    const res = await proxy(get('/api/mobile/auth/login', viaProxy));
    expect(res.status).toBe(404);
  });

  it('lets the mobile console and its APIs through on the public host', async () => {
    expect((await proxy(get('/m/assignments', viaProxy))).status).toBe(200);
    expect((await proxy(get('/api/mobile/reports', viaProxy))).status).toBe(200);
    expect((await proxy(get('/api/auth/login', viaProxy))).status).toBe(200);
  });

  it('redirects / to https://<public-host>/m', async () => {
    const res = await proxy(get('/', viaProxy));
    expect(res.status).toBe(307);
    expect(res.headers.get('location')).toBe(`https://${PUBLIC_HOST}/m`);
  });

  it('still emits security headers on a public-host 404', async () => {
    const res = await proxy(get('/settings', viaProxy));
    expect(res.headers.get('X-Frame-Options')).toBe('DENY');
  });

  it('leaves LAN hosts alone (dashboard still bounces to /login)', async () => {
    const res = await proxy(get('/settings', { host: '10.88.0.69:4010' }));
    expect(res.status).toBe(307);
    expect(new URL(res.headers.get('location')!).pathname).toBe('/login');
  });

  it('cannot be bypassed by an unlisted X-Forwarded-Host when Host is the public hostname', async () => {
    const res = await proxy(get('/settings', { host: PUBLIC_HOST, 'x-forwarded-host': 'not-listed.example' }));
    expect(res.status).toBe(404);
  });

  it('redirects / using the matched configured host, not the spoofed header', async () => {
    const res = await proxy(get('/', { host: PUBLIC_HOST, 'x-forwarded-host': 'evil.example' }));
    expect(res.status).toBe(307);
    expect(res.headers.get('location')).toBe(`https://${PUBLIC_HOST}/m`);
  });

  it('gates on an unlisted Host when X-Forwarded-Host carries the public hostname', async () => {
    const res = await proxy(get('/settings', { host: 'localhost:4010', 'x-forwarded-host': PUBLIC_HOST }));
    expect(res.status).toBe(404);
  });

  it('matches the public hostname case-insensitively and ignores its port', async () => {
    const res = await proxy(get('/settings', { 'x-forwarded-host': 'FLEETOPS-M.GOLDBELL.COM.SG:443' }));
    expect(res.status).toBe(404);
  });

  it('denies a trailing-slash dashboard path on the public host', async () => {
    const res = await proxy(get('/settings/', viaProxy));
    expect(res.status).toBe(404);
  });

  it('is inert when MOBILE_PUBLIC_HOSTS is unset', async () => {
    delete process.env.MOBILE_PUBLIC_HOSTS;
    const res = await proxy(get('/settings', viaProxy));
    expect(res.status).toBe(307);
    expect(new URL(res.headers.get('location')!).pathname).toBe('/login');
  });
});

describe('proxy — static assets', () => {
  it('serves the PWA manifest without a session', async () => {
    const res = await proxy(get('/manifest.webmanifest', { host: '10.88.0.69:4010' }));
    expect(res.status).toBe(200);
  });

  it('serves the PWA manifest without a session on the public host', async () => {
    const res = await proxy(get('/manifest.webmanifest', { 'x-forwarded-host': PUBLIC_HOST }));
    expect(res.status).toBe(200);
  });
});
