import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Guards the @azure/identity contract Fabric SQL auth relies on: credential
// constructor arguments and the scope passed to getToken. No Azure calls.
const m = vi.hoisted(() => ({
  clientSecretCtor: vi.fn(),
  defaultCtor: vi.fn(),
  getToken: vi.fn(),
}));

vi.mock('@azure/identity', () => ({
  ClientSecretCredential: class {
    constructor(...args: unknown[]) {
      m.clientSecretCtor(...args);
    }
    getToken = m.getToken;
  },
  DefaultAzureCredential: class {
    constructor(...args: unknown[]) {
      m.defaultCtor(...args);
    }
    getToken = m.getToken;
  },
}));

const ENV_KEYS = [
  'AZURE_AD_TENANT_ID',
  'AZURE_TENANT_ID',
  'AZURE_AD_CLIENT_ID',
  'AZURE_CLIENT_ID',
  'AZURE_AD_CLIENT_SECRET',
  'AZURE_CLIENT_SECRET',
  'FABRIC_USERNAME',
  'FABRIC_PASSWORD',
  'AZURE_AD_USERNAME',
  'AZURE_AD_PASSWORD',
  'FABRIC_SQL_ENDPOINT',
] as const;

async function loadModule() {
  vi.resetModules();
  return import('./fabric-auth');
}

describe('fabric-auth token credentials', () => {
  beforeEach(() => {
    for (const key of ENV_KEYS) vi.stubEnv(key, '');
    vi.stubEnv('FABRIC_SQL_ENDPOINT', 'example.datawarehouse.fabric.microsoft.com');
    m.clientSecretCtor.mockReset();
    m.defaultCtor.mockReset();
    m.getToken.mockReset();
    m.getToken.mockResolvedValue({ token: 'fabric-token', expiresOnTimestamp: Date.now() + 3_600_000 });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('uses ClientSecretCredential when the app registration is configured', async () => {
    vi.stubEnv('AZURE_AD_TENANT_ID', 'tenant-1');
    vi.stubEnv('AZURE_AD_CLIENT_ID', 'client-1');
    vi.stubEnv('AZURE_AD_CLIENT_SECRET', 'secret-1');
    const { getFabricToken } = await loadModule();

    await expect(getFabricToken()).resolves.toBe('fabric-token');
    expect(m.clientSecretCtor).toHaveBeenCalledWith('tenant-1', 'client-1', 'secret-1');
    expect(m.defaultCtor).not.toHaveBeenCalled();
    expect(m.getToken).toHaveBeenCalledWith('https://database.windows.net/.default');
  });

  it('falls back to DefaultAzureCredential without a client secret', async () => {
    const { getFabricToken } = await loadModule();

    await expect(getFabricToken()).resolves.toBe('fabric-token');
    expect(m.defaultCtor).toHaveBeenCalledTimes(1);
    expect(m.clientSecretCtor).not.toHaveBeenCalled();
    expect(m.getToken).toHaveBeenCalledWith('https://database.windows.net/.default');
  });

  it('builds an access-token mssql config from the acquired token', async () => {
    const { buildFabricSqlConfig } = await loadModule();

    const config = await buildFabricSqlConfig();
    expect(config.authentication).toEqual({
      type: 'azure-active-directory-access-token',
      options: { token: 'fabric-token' },
    });
  });

  it('throws when the credential returns no token', async () => {
    m.getToken.mockResolvedValue(null);
    const { getFabricToken } = await loadModule();

    await expect(getFabricToken()).rejects.toThrow('Failed to acquire Azure AD token');
  });

  it('skips @azure/identity entirely for password auth', async () => {
    vi.stubEnv('FABRIC_USERNAME', 'svc@example.com');
    vi.stubEnv('FABRIC_PASSWORD', 'pw');
    vi.stubEnv('AZURE_AD_TENANT_ID', 'tenant-1');
    vi.stubEnv('AZURE_AD_CLIENT_ID', 'client-1');
    const { buildFabricSqlConfig } = await loadModule();

    const config = await buildFabricSqlConfig();
    expect(config.authentication?.type).toBe('azure-active-directory-password');
    expect(m.clientSecretCtor).not.toHaveBeenCalled();
    expect(m.defaultCtor).not.toHaveBeenCalled();
    expect(m.getToken).not.toHaveBeenCalled();
  });
});
