import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';

// The proxy only needs verifyToken; keep mssql / db out of this test.
vi.mock('@/lib/auth', () => ({ verifyToken: vi.fn(async () => null) }));

import { PERMISSIONS_POLICY, proxy } from './proxy';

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

  it('404s the costing feed on the public host, with or without a key', async () => {
    const plain = await proxy(get('/api/integrations/costing-feed', viaProxy));
    expect(plain.status).toBe(404);
    const keyed = await proxy(
      get('/api/integrations/costing-feed', { ...viaProxy, 'x-integration-key': 'k'.repeat(40) }),
    );
    expect(keyed.status).toBe(404);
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

  it('lets our own pages use location and the camera (condition GPS, in-app camera); microphone and payment stay off', async () => {
    const res = await proxy(get('/m', viaProxy));
    expect(res.headers.get('Permissions-Policy')).toBe(PERMISSIONS_POLICY);
    expect(PERMISSIONS_POLICY).toContain('geolocation=(self)');
    expect(PERMISSIONS_POLICY).toContain('camera=(self)');
    expect(PERMISSIONS_POLICY).toContain('microphone=()');
    expect(PERMISSIONS_POLICY).toContain('payment=()');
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

describe('VAPT CSP regressions', () => {
  it('denies framing on public, rejected and redirected requests', async () => {
    for (const path of ['/login', '/api/not-authenticated', '/settings']) {
      const res = await proxy(get(path));
      expect(res.headers.get('content-security-policy')?.match(/frame-ancestors [^;]+/g)).toEqual(["frame-ancestors 'none'"]);
    }
  });

  it('uses a fresh script nonce and forwards the same policy to Next rendering', async () => {
    const first = await proxy(get('/login', { 'x-nonce': 'attacker', 'content-security-policy': "script-src 'unsafe-inline'" }));
    const second = await proxy(get('/login'));
    const csp = first.headers.get('content-security-policy')!;
    const script = csp.split(';').find((v) => v.trim().startsWith('script-src '))!;
    expect(script).not.toContain("'unsafe-inline'");
    const nonce = script.match(/'nonce-([^']+)'/)?.[1];
    expect(nonce).toMatch(/^[A-Za-z0-9+/]{24,}={0,2}$/);
    expect(nonce).not.toBe('attacker');
    expect(second.headers.get('content-security-policy')).not.toContain(`'nonce-${nonce}'`);
    expect(first.headers.get('x-middleware-request-content-security-policy')).toBe(csp);
    expect(first.headers.get('x-middleware-request-x-nonce')).toBe(nonce);
  });
});

it('production CSP allows only nonced script/style elements and has no eval allowance', async () => {
  vi.stubEnv('NODE_ENV', 'production');
  try {
    const res = await proxy(get('/login'));
    const csp = res.headers.get('content-security-policy')!;
    expect(csp).not.toContain("'unsafe-eval'");
    expect(csp).toMatch(/style-src 'self' 'nonce-[^']+'/);
    expect(csp.split(';').find((v) => v.trim().startsWith('style-src '))).not.toContain("'unsafe-inline'");
    expect(csp).toContain("style-src-attr 'none'");
    expect(csp).not.toContain("'unsafe-inline'");
  } finally {
    vi.unstubAllEnvs();
  }
});

describe('proxy — vendor portal and quotation link admission', () => {
  const lan = { host: '10.88.0.69:4010' };
  const passes = async (path: string, headers: Record<string, string> = lan) =>
    (await proxy(get(path, headers))).status === 200;

  it.each([
    '/v',
    '/v/login',
    '/v/jobs/abc',
    '/api/vendor/auth/login',
    '/q/abc',
    '/api/quotations/portal/abc',
    '/api/quotations/portal/abc/submit',
  ])('treats %s as public', async (path) => {
    expect(await passes(path)).toBe(true);
  });

  it.each(['/api/quotations/portal', '/vendors', '/vehicle-history', '/vouchers', '/api/vendors'])(
    'does not treat %s as public',
    async (path) => {
      expect(await passes(path)).toBe(false);
    },
  );

  it('adds vendor-surface headers on /v/login and /api/vendor/*', async () => {
    for (const path of ['/v/login', '/api/vendor/jobs']) {
      const res = await proxy(get(path, lan));
      expect(res.headers.get('Referrer-Policy')).toBe('no-referrer');
      expect(res.headers.get('Cross-Origin-Opener-Policy')).toBe('same-origin');
      expect(res.headers.get('X-Frame-Options')).toBe('DENY');
      expect(res.headers.get('Content-Security-Policy')).toContain("frame-ancestors 'none'");
    }
  });

  it('sets Cache-Control no-store on /api/vendor/* only', async () => {
    expect((await proxy(get('/api/vendor/jobs', lan))).headers.get('Cache-Control')).toBe('no-store');
    expect((await proxy(get('/v/login', lan))).headers.get('Cache-Control')).toBeNull();
    const login = await proxy(get('/login', lan));
    expect(login.headers.get('Cache-Control')).toBeNull();
    expect(login.headers.get('Referrer-Policy')).toBe('strict-origin-when-cross-origin');
  });

  it('lets /api/vendor/jobs through with only a staff cookie (route itself 401s)', async () => {
    expect(await passes('/api/vendor/jobs', { ...lan, cookie: 'fleetops_token=abc' })).toBe(true);
  });

  it('ignores a vendor cookie on staff routes', async () => {
    const headers = { ...lan, cookie: 'fleetops_vendor=abc' };
    const page = await proxy(get('/vendors', headers));
    expect(page.status).toBe(307);
    expect(new URL(page.headers.get('location')!).pathname).toBe('/login');
    expect((await proxy(get('/api/vendors', headers))).status).toBe(401);
  });
});

describe('proxy — costing feed machine route', () => {
  it('lets GET /api/integrations/costing-feed reach its handler with no session cookie', async () => {
    const res = await proxy(get('/api/integrations/costing-feed'));
    expect(res.status).toBe(200);
    expect(res.headers.get('location')).toBeNull();
  });

  it('gives no exemption to sub-paths, siblings or other methods', async () => {
    expect((await proxy(get('/api/integrations/costing-feed/anything-else'))).status).toBe(401);
    expect((await proxy(get('/api/integrations/other'))).status).toBe(401);
    const post = new NextRequest('http://10.88.0.69:4010/api/integrations/costing-feed', { method: 'POST' });
    expect((await proxy(post)).status).toBe(401);
    const head = new NextRequest('http://10.88.0.69:4010/api/integrations/costing-feed', { method: 'HEAD' });
    expect((await proxy(head)).status).toBe(401);
  });
});

describe('proxy — real-user speed beacon', () => {
  it('admits /api/vitals without a session (phones and vendors have no cookie)', async () => {
    const res = await proxy(new NextRequest('http://10.88.0.69:4010/api/vitals', { method: 'POST', body: '{}' }));
    expect(res.status).not.toBe(401);
    expect(res.headers.get('location')).toBeNull();
  });
});
