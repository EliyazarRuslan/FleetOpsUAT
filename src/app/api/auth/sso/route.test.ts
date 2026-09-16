import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

beforeEach(() => {
  vi.resetModules();
  vi.unstubAllEnvs();
});

function req(headers: Record<string, string> = {}) {
  return new NextRequest('http://localhost/api/auth/sso', { headers });
}

async function loadRoute() {
  return import('./route');
}

describe('GET /api/auth/sso', () => {
  it('500 when AZURE_AD_TENANT_ID missing', async () => {
    vi.stubEnv('AZURE_AD_TENANT_ID', '');
    vi.stubEnv('AZURE_AD_CLIENT_ID', 'cid');
    vi.stubEnv('JWT_SECRET', 'secret');
    vi.stubEnv('AZURE_AD_REDIRECT_URI', '');
    vi.stubEnv('MOBILE_PUBLIC_HOSTS', '');
    vi.stubEnv('PUBLIC_APP_URL', 'https://app.example.com');
    const { GET } = await loadRoute();
    const res = await GET(req());
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toMatch(/AZURE_AD/);
  });

  it('500 when AZURE_AD_CLIENT_ID missing', async () => {
    vi.stubEnv('AZURE_AD_TENANT_ID', 'tid');
    vi.stubEnv('AZURE_AD_CLIENT_ID', '');
    vi.stubEnv('JWT_SECRET', 'secret');
    vi.stubEnv('AZURE_AD_REDIRECT_URI', '');
    vi.stubEnv('MOBILE_PUBLIC_HOSTS', '');
    vi.stubEnv('PUBLIC_APP_URL', 'https://app.example.com');
    const { GET } = await loadRoute();
    const res = await GET(req());
    expect(res.status).toBe(500);
  });

  it('500 in production when no redirect URI can be resolved', async () => {
    vi.stubEnv('AZURE_AD_TENANT_ID', 'tid');
    vi.stubEnv('AZURE_AD_CLIENT_ID', 'cid');
    vi.stubEnv('JWT_SECRET', 'secret');
    vi.stubEnv('AZURE_AD_REDIRECT_URI', '');
    vi.stubEnv('MOBILE_PUBLIC_HOSTS', '');
    vi.stubEnv('PUBLIC_APP_URL', '');
    vi.stubEnv('NODE_ENV', 'production');
    const { GET } = await loadRoute();
    const res = await GET(req());
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toMatch(/SSO not configured/);
  });

  it('redirects with PUBLIC_APP_URL when set', async () => {
    vi.stubEnv('AZURE_AD_TENANT_ID', 'tid');
    vi.stubEnv('AZURE_AD_CLIENT_ID', 'cid');
    vi.stubEnv('JWT_SECRET', 'secret');
    vi.stubEnv('AZURE_AD_REDIRECT_URI', '');
    vi.stubEnv('MOBILE_PUBLIC_HOSTS', '');
    vi.stubEnv('PUBLIC_APP_URL', 'https://app.example.com');
    const { GET } = await loadRoute();
    const res = await GET(req());
    expect(res.status).toBe(307);
    const location = res.headers.get('location') || '';
    expect(location).toMatch(/^https:\/\/login\.microsoftonline\.com\/tid\/oauth2\/v2\.0\/authorize\?/);
    expect(decodeURIComponent(location)).toContain('redirect_uri=https://app.example.com/api/auth/sso/callback');
    expect(location).toContain('client_id=cid');
    expect(location).toContain('response_type=code');
    expect(location).toContain('scope=openid');
  });

  it('falls back to host header in development when PUBLIC_APP_URL unset', async () => {
    vi.stubEnv('AZURE_AD_TENANT_ID', 'tid');
    vi.stubEnv('AZURE_AD_CLIENT_ID', 'cid');
    vi.stubEnv('JWT_SECRET', 'secret');
    vi.stubEnv('AZURE_AD_REDIRECT_URI', '');
    vi.stubEnv('MOBILE_PUBLIC_HOSTS', '');
    vi.stubEnv('PUBLIC_APP_URL', '');
    vi.stubEnv('NODE_ENV', 'development');
    const { GET } = await loadRoute();
    const res = await GET(req({ host: 'localhost:4010' }));
    expect(res.status).toBe(307);
    const location = decodeURIComponent(res.headers.get('location') || '');
    expect(location).toContain('redirect_uri=http://localhost:4010/api/auth/sso/callback');
  });

  it('strips trailing slash from PUBLIC_APP_URL', async () => {
    vi.stubEnv('AZURE_AD_TENANT_ID', 'tid');
    vi.stubEnv('AZURE_AD_CLIENT_ID', 'cid');
    vi.stubEnv('JWT_SECRET', 'secret');
    vi.stubEnv('AZURE_AD_REDIRECT_URI', '');
    vi.stubEnv('MOBILE_PUBLIC_HOSTS', '');
    vi.stubEnv('PUBLIC_APP_URL', 'https://app.example.com/');
    const { GET } = await loadRoute();
    const res = await GET(req());
    const location = decodeURIComponent(res.headers.get('location') || '');
    expect(location).toContain('redirect_uri=https://app.example.com/api/auth/sso/callback');
    expect(location).not.toContain('//api/auth/sso/callback');
  });

  it('uses the App Proxy public reply URL when Host is the internal alias', async () => {
    vi.stubEnv('AZURE_AD_TENANT_ID', 'tid');
    vi.stubEnv('AZURE_AD_CLIENT_ID', 'cid');
    vi.stubEnv('JWT_SECRET', 'secret');
    vi.stubEnv('AZURE_AD_REDIRECT_URI', 'https://fleetops.goldbell.com.sg/api/auth/sso/callback');
    vi.stubEnv('PUBLIC_APP_URL', 'https://fleetops.goldbell.com.sg');
    vi.stubEnv(
      'MOBILE_PUBLIC_HOSTS',
      'fleetopsmobile-goldbellcorp.msappproxy.net,fleetops-mobile.internal',
    );
    const { GET } = await loadRoute();
    const res = await GET(req({ host: 'fleetops-mobile.internal:4011' }));
    expect(res.status).toBe(307);
    const location = decodeURIComponent(res.headers.get('location') || '');
    expect(location).toContain(
      'redirect_uri=https://fleetopsmobile-goldbellcorp.msappproxy.net/api/auth/sso/callback',
    );
  });
});
