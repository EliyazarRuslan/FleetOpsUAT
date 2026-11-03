import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({ verify: vi.fn() }));
vi.mock('./session', async (orig) => ({
  ...(await orig<typeof import('./session')>()),
  verifyVendorRequest: m.verify,
}));
vi.mock('@/lib/db', () => ({ getPool: vi.fn(), getReadPool: vi.fn(), sql: {} }));

import { assertSameOrigin, requireJson, requireVendor, vendorJson } from './guard';

const principal = { vendorUserId: 'u1', vendorId: 'v1', username: 'ahmad', displayName: 'Ahmad', mustChangePassword: false };

function req(method: string, headers: Record<string, string>) {
  return new NextRequest('https://fleet.example/api/vendor/x', { method, headers });
}
const same = { origin: 'https://fleet.example', host: 'fleet.example' };

beforeEach(() => {
  vi.stubEnv('VENDOR_PORTAL_ENABLED', '1');
  m.verify.mockReset().mockResolvedValue(principal);
});
afterEach(() => vi.unstubAllEnvs());

describe('assertSameOrigin', () => {
  it('ignores safe methods', () => {
    expect(assertSameOrigin(req('GET', {}))).toBeNull();
  });
  it('passes a matching origin', () => {
    expect(assertSameOrigin(req('POST', same))).toBeNull();
  });
  it('403s a missing or foreign or malformed origin', () => {
    expect(assertSameOrigin(req('POST', { host: 'fleet.example' }))?.status).toBe(403);
    expect(assertSameOrigin(req('DELETE', { ...same, origin: 'https://evil.example' }))?.status).toBe(403);
    expect(assertSameOrigin(req('PATCH', { ...same, origin: 'null' }))?.status).toBe(403);
  });
  it('uses the first x-forwarded-host entry, trimmed', () => {
    const h = { origin: 'https://portal.goldbell.sg', host: 'internal:4010', 'x-forwarded-host': ' portal.goldbell.sg , proxy.local' };
    expect(assertSameOrigin(req('POST', h))).toBeNull();
    const spoof = { ...h, 'x-forwarded-host': 'proxy.local, portal.goldbell.sg' };
    expect(assertSameOrigin(req('POST', spoof))?.status).toBe(403);
  });
});

describe('assertSameOrigin ports', () => {
  it('requires a non-default port to match', () => {
    const origin = 'https://fleet.example:8443';
    expect(assertSameOrigin(req('POST', { origin, host: 'fleet.example:8443' }))).toBeNull();
    expect(assertSameOrigin(req('POST', { origin, host: 'fleet.example' }))?.status).toBe(403);
  });
});

describe('assertSameOrigin behind the public edge (Entra App Proxy rewrites Host, adds no X-Forwarded-Host)', () => {
  const edge = 'fleetops-m.goldbell.com.sg';
  beforeEach(() => vi.stubEnv('MOBILE_PUBLIC_HOSTS', `${edge}, fleetops-mobile.internal`));

  it('passes the public origin when Host is the internal alias', () => {
    expect(assertSameOrigin(req('POST', { origin: `https://${edge}`, host: 'fleetops-mobile.internal' }))).toBeNull();
  });
  it('is case-insensitive on the origin hostname', () => {
    expect(assertSameOrigin(req('POST', { origin: 'https://FleetOps-M.Goldbell.com.sg', host: 'fleetops-mobile.internal' }))).toBeNull();
  });
  it('403s a foreign or plain-http origin even on the edge', () => {
    expect(assertSameOrigin(req('POST', { origin: 'https://evil.example', host: 'fleetops-mobile.internal' }))?.status).toBe(403);
    expect(assertSameOrigin(req('POST', { origin: `http://${edge}`, host: 'fleetops-mobile.internal' }))?.status).toBe(403);
    expect(assertSameOrigin(req('POST', { origin: `https://${edge}.evil.example`, host: 'fleetops-mobile.internal' }))?.status).toBe(403);
  });
  it('does not widen LAN requests: a public origin against a LAN host still 403s', () => {
    expect(assertSameOrigin(req('POST', { origin: `https://${edge}`, host: 'fleetopsuat.goldbell.com.sg:4010' }))?.status).toBe(403);
  });
  it('without MOBILE_PUBLIC_HOSTS nothing changes', () => {
    vi.stubEnv('MOBILE_PUBLIC_HOSTS', '');
    expect(assertSameOrigin(req('POST', { origin: `https://${edge}`, host: 'fleetops-mobile.internal' }))?.status).toBe(403);
  });
});

describe('requireJson / vendorJson', () => {
  it('415s a mutation without a JSON content type', () => {
    expect(requireJson(req('POST', { 'content-type': 'text/plain' }))?.status).toBe(415);
    expect(requireJson(req('POST', {}))?.status).toBe(415);
    expect(requireJson(req('POST', { 'content-type': 'application/json; charset=utf-8' }))).toBeNull();
    expect(requireJson(req('GET', {}))).toBeNull();
  });
  it('accepts only the application/json essence, case-insensitive', () => {
    expect(requireJson(req('POST', { 'content-type': ' Application/JSON ' }))).toBeNull();
    expect(requireJson(req('POST', { 'content-type': 'application/json;charset=UTF-8' }))).toBeNull();
    expect(requireJson(req('POST', { 'content-type': 'application/jsonx' }))?.status).toBe(415);
    expect(requireJson(req('POST', { 'content-type': 'application/json-patch+json' }))?.status).toBe(415);
  });
  it('always sets no-store', () => {
    const res = vendorJson({ ok: 1 }, { status: 201, headers: { 'x-a': 'b' } });
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('x-a')).toBe('b');
    expect(res.status).toBe(201);
  });
});

describe('requireVendor', () => {
  it('503 when the portal is disabled', async () => {
    vi.stubEnv('VENDOR_PORTAL_ENABLED', '0');
    const g = await requireVendor(req('GET', {}));
    expect('response' in g && g.response.status).toBe(503);
  });
  it('403 on a cross-origin mutation before checking the session', async () => {
    const g = await requireVendor(req('POST', { ...same, origin: 'https://evil.example' }));
    expect('response' in g && g.response.status).toBe(403);
    expect(m.verify).not.toHaveBeenCalled();
  });
  it('401 without a session', async () => {
    m.verify.mockResolvedValue(null);
    const g = await requireVendor(req('GET', {}));
    expect('response' in g && g.response.status).toBe(401);
  });
  it('403 while a password change is pending', async () => {
    m.verify.mockResolvedValue({ ...principal, mustChangePassword: true });
    const g = await requireVendor(req('GET', {}));
    expect('response' in g && g.response.status).toBe(403);
  });
  it('allowPasswordChange lets a pending-change session through', async () => {
    m.verify.mockResolvedValue({ ...principal, mustChangePassword: true });
    const g = await requireVendor(req('GET', {}), { allowPasswordChange: true });
    expect('principal' in g && g.principal.vendorUserId).toBe('u1');
  });
  it('returns the principal', async () => {
    const g = await requireVendor(req('POST', same));
    expect(g).toEqual({ principal });
  });
});
