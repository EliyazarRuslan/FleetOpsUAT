import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Guards the @azure/identity contract the Graph/SharePoint client relies on:
// ClientSecretCredential args, the Graph scope, and the bearer header.
// fetch is stubbed, so nothing reaches Azure or Graph.
const m = vi.hoisted(() => ({
  ctor: vi.fn(),
  getToken: vi.fn(),
}));

vi.mock('@azure/identity', () => ({
  ClientSecretCredential: class {
    constructor(...args: unknown[]) {
      m.ctor(...args);
    }
    getToken = m.getToken;
  },
}));

async function loadModule() {
  vi.resetModules();
  return import('./client');
}

describe('sharepoint client credential', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.stubEnv('AZURE_AD_TENANT_ID', 'tenant-1');
    vi.stubEnv('AZURE_AD_CLIENT_ID', 'client-1');
    vi.stubEnv('AZURE_AD_CLIENT_SECRET', 'secret-1');
    vi.stubEnv('SHAREPOINT_SITE_HOST', 'example.sharepoint.com');
    vi.stubEnv('SHAREPOINT_SITE_PATH', '/sites/Test');
    m.ctor.mockReset();
    m.getToken.mockReset();
    m.getToken.mockResolvedValue({ token: 'graph-token', expiresOnTimestamp: Date.now() + 3_600_000 });
    fetchMock.mockReset();
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ id: 'site-1' }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('constructs ClientSecretCredential and requests the Graph scope', async () => {
    const { resolveSiteId } = await loadModule();

    await expect(resolveSiteId()).resolves.toBe('site-1');
    expect(m.ctor).toHaveBeenCalledWith('tenant-1', 'client-1', 'secret-1');
    expect(m.getToken).toHaveBeenCalledWith('https://graph.microsoft.com/.default');

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://graph.microsoft.com/v1.0/sites/example.sharepoint.com:/sites/Test');
    expect(new Headers(init.headers).get('Authorization')).toBe('Bearer graph-token');
  });

  it('fails clearly when the credential returns no token', async () => {
    m.getToken.mockResolvedValue(null);
    const { resolveSiteId } = await loadModule();

    await expect(resolveSiteId()).rejects.toThrow('Failed to acquire Graph access token');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('refuses to build a credential without the app registration', async () => {
    vi.stubEnv('AZURE_AD_CLIENT_SECRET', '');
    const { resolveSiteId } = await loadModule();

    await expect(resolveSiteId()).rejects.toThrow('AZURE_AD_CLIENT_SECRET is required');
    expect(m.ctor).not.toHaveBeenCalled();
  });
});
