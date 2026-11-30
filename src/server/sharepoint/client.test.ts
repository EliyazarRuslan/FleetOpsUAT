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

describe('sharepoint ensureFolder', () => {
  const fetchMock = vi.fn();
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
  /** Graph as a small script: each "METHOD path-suffix" answers in turn (the last answer repeats). */
  function graph(script: Record<string, Response[]>) {
    const calls: string[] = [];
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      const key = Object.keys(script).find((k) => k.startsWith(`${method} `) && url.endsWith(k.slice(method.length + 1)));
      calls.push(`${method} ${url.replace('https://graph.microsoft.com/v1.0', '')}`);
      if (!key) throw new Error(`unexpected Graph call: ${method} ${url}`);
      const answers = script[key];
      return (answers.length > 1 ? answers.shift()! : answers[0]).clone();
    });
    return calls;
  }
  const BASE = {
    'GET /sites/example.sharepoint.com:/sites/Test': [json({ id: 'site-1' })],
    'GET /sites/site-1/drives': [json({ value: [{ id: 'drive-1', name: 'Documents' }] })],
    'GET /root:/FleetOps': [json({ id: 'root-folder' })],
  };

  beforeEach(() => {
    vi.stubEnv('AZURE_AD_TENANT_ID', 'tenant-1');
    vi.stubEnv('AZURE_AD_CLIENT_ID', 'client-1');
    vi.stubEnv('AZURE_AD_CLIENT_SECRET', 'secret-1');
    vi.stubEnv('SHAREPOINT_SITE_HOST', 'example.sharepoint.com');
    vi.stubEnv('SHAREPOINT_SITE_PATH', '/sites/Test');
    m.getToken.mockReset();
    m.getToken.mockResolvedValue({ token: 'graph-token', expiresOnTimestamp: Date.now() + 3_600_000 });
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('creates a missing folder and returns its id', async () => {
    const calls = graph({
      ...BASE,
      'GET /root:/FleetOps/SMD6240J': [json({ error: { code: 'itemNotFound' } }, 404)],
      'POST /items/root-folder/children': [json({ id: 'plate-folder' }, 201)],
    });
    const { ensureFolder } = await loadModule();
    await expect(ensureFolder(['FleetOps', 'SMD6240J'])).resolves.toBe('plate-folder');
    expect(calls.filter((c) => c.startsWith('POST'))).toHaveLength(1);
  });

  it('uses the folder another upload created at the same moment, instead of failing', async () => {
    graph({
      ...BASE,
      'GET /root:/FleetOps/SMD6240J': [json({ error: { code: 'itemNotFound' } }, 404), json({ id: 'plate-folder' })],
      'POST /items/root-folder/children': [json({ error: { code: 'nameAlreadyExists' } }, 409)],
    });
    const { ensureFolder } = await loadModule();
    await expect(ensureFolder(['FleetOps', 'SMD6240J'])).resolves.toBe('plate-folder');
  });

  it('still fails when the folder cannot be created for any other reason', async () => {
    graph({
      ...BASE,
      'GET /root:/FleetOps/SMD6240J': [json({ error: { code: 'itemNotFound' } }, 404)],
      'POST /items/root-folder/children': [json({ error: { code: 'accessDenied' } }, 403)],
    });
    const { ensureFolder } = await loadModule();
    await expect(ensureFolder(['FleetOps', 'SMD6240J'])).rejects.toThrow(/403/);
  });

  it('fails when a name clash is reported but no folder is there', async () => {
    graph({
      ...BASE,
      'GET /root:/FleetOps/SMD6240J': [json({ error: { code: 'itemNotFound' } }, 404)],
      'POST /items/root-folder/children': [json({ error: { code: 'nameAlreadyExists' } }, 409)],
    });
    const { ensureFolder } = await loadModule();
    await expect(ensureFolder(['FleetOps', 'SMD6240J'])).rejects.toThrow(/409/);
  });

  it('deletes a drive item (to the site recycle bin); one already gone counts as done', async () => {
    const calls = graph({
      ...BASE,
      'DELETE /drives/drive-1/items/item-9': [new Response(null, { status: 204 }), new Response(JSON.stringify({ error: { code: 'itemNotFound' } }), { status: 404 })],
    });
    const { deleteDriveItem } = await loadModule();
    await expect(deleteDriveItem('item-9')).resolves.toBe('deleted');
    await expect(deleteDriveItem('item-9')).resolves.toBe('missing');
    expect(calls.filter((c) => c.startsWith('DELETE'))).toEqual(['DELETE /drives/drive-1/items/item-9', 'DELETE /drives/drive-1/items/item-9']);
  });

  it('fails a delete Graph refuses for any other reason', async () => {
    graph({ ...BASE, 'DELETE /drives/drive-1/items/item-9': [json({ error: { code: 'accessDenied' } }, 403)] });
    const { deleteDriveItem } = await loadModule();
    await expect(deleteDriveItem('item-9')).rejects.toThrow(/403/);
  });
});

