import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';

const dbMocks = vi.hoisted(() => ({
  getPool: vi.fn(),
  signToken: vi.fn(async () => 'jwt'),
  setTokenCookie: vi.fn((res: Response) => res),
  hashPassword: vi.fn(async () => 'hashed'),
  logAudit: vi.fn(async () => undefined),
}));

vi.mock('@/lib/auth', () => ({
  signToken: dbMocks.signToken,
  setTokenCookie: dbMocks.setTokenCookie,
  hashPassword: dbMocks.hashPassword,
}));
vi.mock('@/lib/db', () => ({
  getPool: dbMocks.getPool,
  sql: {
    VarChar: () => 'VarChar',
    NVarChar: () => 'NVarChar',
    Int: 'Int',
  },
}));
vi.mock('@/lib/audit', () => ({ logAudit: dbMocks.logAudit }));

function makePool(recordsets: unknown[][] = []) {
  let i = 0;
  const chain = () => {
    const c: { input: ReturnType<typeof vi.fn>; query: ReturnType<typeof vi.fn> } = {
      input: vi.fn(() => c),
      query: vi.fn(async () => ({ recordset: recordsets[i++] || [] })),
    };
    return c;
  };
  return { request: vi.fn(() => chain()) };
}

function req(query: Record<string, string> = {}, headers: Record<string, string> = {}) {
  const url = new URL('http://localhost/api/auth/sso/callback');
  for (const [k, v] of Object.entries(query)) url.searchParams.set(k, v);
  return new NextRequest(url, { headers });
}

const realFetch = global.fetch;

beforeEach(() => {
  vi.resetModules();
  vi.unstubAllEnvs();
  vi.clearAllMocks();
  dbMocks.signToken.mockResolvedValue('jwt');
  dbMocks.setTokenCookie.mockImplementation((res: Response) => res);
  dbMocks.hashPassword.mockResolvedValue('hashed');
  dbMocks.logAudit.mockResolvedValue(undefined);
});

afterEach(() => {
  global.fetch = realFetch;
});

async function loadRoute() {
  return import('./route');
}

function setEnv(overrides: Record<string, string | undefined> = {}) {
  const defaults: Record<string, string> = {
    AZURE_AD_TENANT_ID: 'tid',
    AZURE_AD_CLIENT_ID: 'cid',
    AZURE_AD_CLIENT_SECRET: 'sec',
    AZURE_AD_REDIRECT_URI: '',
    AZURE_AD_PUBLIC_REDIRECT_URI: '',
    MOBILE_PUBLIC_HOSTS: '',
    JWT_SECRET: 'jwt-secret',
    PUBLIC_APP_URL: 'https://app.example.com',
    NODE_ENV: 'test',
  };
  for (const [k, v] of Object.entries({ ...defaults, ...overrides })) {
    vi.stubEnv(k, v ?? '');
  }
}

async function signedState(redirect = '/', redirectUri?: string) {
  const { SignJWT } = await import('jose');
  return new SignJWT({ redirect, ...(redirectUri ? { redirectUri } : {}) })
    .setProtectedHeader({ alg: 'HS256' })
    .setExpirationTime('10m')
    .sign(new TextEncoder().encode('jwt-secret'));
}

describe('GET /api/auth/sso/callback', () => {
  it('500 when AZURE_AD_CLIENT_SECRET missing', async () => {
    setEnv({ AZURE_AD_CLIENT_SECRET: '' });
    const { GET } = await loadRoute();
    const res = await GET(req({ code: 'abc', state: await signedState() }));
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toMatch(/AZURE_AD_CLIENT_SECRET/);
  });

  it('500 in production when no redirect URI can be resolved', async () => {
    setEnv({ PUBLIC_APP_URL: '', AZURE_AD_REDIRECT_URI: '', NODE_ENV: 'production' });
    const { GET } = await loadRoute();
    const res = await GET(req({ code: 'abc', state: await signedState() }));
    expect(res.status).toBe(500);
  });

  it('uses redirectUri from state for token exchange and post-login base', async () => {
    setEnv({
      MOBILE_PUBLIC_HOSTS:
        'fleetopsmobile-goldbellcorp.msappproxy.net,fleetops-mobile.internal',
      AZURE_AD_REDIRECT_URI: 'https://fleetops.goldbell.com.sg/api/auth/sso/callback',
      PUBLIC_APP_URL: 'https://fleetops.goldbell.com.sg',
    });
    const state = await signedState(
      '/m/sso/bridge',
      'https://fleetopsmobile-goldbellcorp.msappproxy.net/api/auth/sso/callback',
    );

    global.fetch = vi.fn(async () => new Response(null, { status: 500 })) as unknown as typeof fetch;
    const { GET } = await loadRoute();
    await GET(
      req(
        { code: 'authcode', state },
        { host: 'fleetops-mobile.internal' },
      ),
    );
    const body = (
      (global.fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0][1] as {
        body: URLSearchParams;
      }
    ).body.toString();
    expect(body).toContain(
      'redirect_uri=' +
        encodeURIComponent(
          'https://fleetopsmobile-goldbellcorp.msappproxy.net/api/auth/sso/callback',
        ),
    );
  });

  it('redirects to /login?error=sso_invalid_state when state JWT is missing', async () => {
    setEnv();
    const { GET } = await loadRoute();
    const res = await GET(req({ code: 'authcode' }));
    expect(res.status).toBe(307);
    expect(res.headers.get('location')).toContain('error=sso_invalid_state');
  });

  it('redirects to /login?error=sso_denied when error param present', async () => {
    setEnv();
    const { GET } = await loadRoute();
    const res = await GET(req({ error: 'access_denied', state: await signedState() }));
    expect(res.status).toBe(307);
    expect(res.headers.get('location')).toBe('https://app.example.com/login?error=sso_denied');
  });

  it('redirects to /login?error=sso_denied when code missing', async () => {
    setEnv();
    const { GET } = await loadRoute();
    const res = await GET(req({ state: await signedState() }));
    expect(res.status).toBe(307);
    expect(res.headers.get('location')).toContain('error=sso_denied');
  });

  it('PUBLIC_APP_URL is used in token-exchange redirect_uri', async () => {
    setEnv();
    global.fetch = vi.fn(async () => new Response(null, { status: 500 })) as unknown as typeof fetch;
    dbMocks.getPool.mockResolvedValue(makePool());
    const { GET } = await loadRoute();
    await GET(req({ code: 'authcode', state: await signedState() }));
    const fetchCalls = (global.fetch as unknown as ReturnType<typeof vi.fn>).mock.calls;
    expect(fetchCalls[0][0]).toContain('login.microsoftonline.com/tid/oauth2/v2.0/token');
    const body = (fetchCalls[0][1] as { body: URLSearchParams }).body.toString();
    expect(body).toContain(
      'redirect_uri=' + encodeURIComponent('https://app.example.com/api/auth/sso/callback'),
    );
  });

  it('redirects to login on token-exchange failure', async () => {
    setEnv();
    global.fetch = vi.fn(async () => new Response(null, { status: 400 })) as unknown as typeof fetch;
    const { GET } = await loadRoute();
    const res = await GET(req({ code: 'authcode', state: await signedState() }));
    expect(res.status).toBe(307);
    expect(res.headers.get('location')).toContain('error=sso_error');
  });

  it('redirects to login when no email derivable', async () => {
    setEnv();
    global.fetch = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ access_token: 'at' }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({}), { status: 200 })) as unknown as typeof fetch;
    const { GET } = await loadRoute();
    const res = await GET(req({ code: 'authcode', state: await signedState() }));
    expect(res.status).toBe(307);
    expect(res.headers.get('location')).toContain('error=sso_no_email');
  });

  it('happy path with existing active user — signs token and redirects to /', async () => {
    setEnv();
    global.fetch = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ access_token: 'at', id_token: 'x.x.x' }), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ mail: 'a@b.com', displayName: 'A B' }), { status: 200 }),
      ) as unknown as typeof fetch;
    dbMocks.getPool.mockResolvedValue(
      makePool([
        [{ id: 5, email: 'a@b.com', role: 'manager', branch_id: 1, status: 'active', is_locked: 0 }],
        [], // update result
      ]),
    );
    const { GET } = await loadRoute();
    const res = await GET(req({ code: 'authcode', state: await signedState() }));
    expect(res.status).toBe(307);
    expect(res.headers.get('location')).toBe('https://app.example.com/');
    expect(dbMocks.signToken).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 5, email: 'a@b.com', role: 'manager' }),
    );
    expect(dbMocks.setTokenCookie).toHaveBeenCalled();
  });

  it('redirects to /login when existing user is locked', async () => {
    setEnv();
    global.fetch = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ access_token: 'at' }), { status: 200 }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ mail: 'a@b.com' }), { status: 200 }),
      ) as unknown as typeof fetch;
    dbMocks.getPool.mockResolvedValue(
      makePool([[{ id: 5, email: 'a@b.com', role: 'manager', branch_id: 1, status: 'active', is_locked: 1 }]]),
    );
    const { GET } = await loadRoute();
    const res = await GET(req({ code: 'authcode', state: await signedState() }));
    expect(res.status).toBe(307);
    expect(res.headers.get('location')).toContain('error=account_locked');
  });

  it('redirects to /login when existing user is inactive', async () => {
    setEnv();
    global.fetch = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ access_token: 'at' }), { status: 200 }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ mail: 'a@b.com' }), { status: 200 }),
      ) as unknown as typeof fetch;
    dbMocks.getPool.mockResolvedValue(
      makePool([[{ id: 5, email: 'a@b.com', role: 'manager', branch_id: 1, status: 'disabled' }]]),
    );
    const { GET } = await loadRoute();
    const res = await GET(req({ code: 'authcode', state: await signedState() }));
    expect(res.status).toBe(307);
    expect(res.headers.get('location')).toContain('error=sso_account_inactive');
  });

  it('auto-provisions new user when not found', async () => {
    setEnv();
    global.fetch = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ access_token: 'at' }), { status: 200 }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ mail: 'new@b.com', displayName: 'New' }), { status: 200 }),
      ) as unknown as typeof fetch;
    dbMocks.getPool.mockResolvedValue(
      makePool([
        [], // lookup miss
        [{ id: 9, email: 'new@b.com', role: 'customer_service', branch_id: null, status: 'active' }],
      ]),
    );
    const { GET } = await loadRoute();
    const res = await GET(req({ code: 'authcode', state: await signedState() }));
    expect(res.status).toBe(307);
    expect(dbMocks.hashPassword).toHaveBeenCalled();
    expect(dbMocks.logAudit).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'SSO_USER_PROVISIONED' }),
    );
  });
});
