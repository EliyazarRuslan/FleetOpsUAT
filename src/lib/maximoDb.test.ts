import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The direct Maximo database connection: what counts as configured, what the
// driver is handed, and that one pool is shared. No real connection is made.
interface FakePool {
  connected: boolean;
  close: ReturnType<typeof vi.fn>;
  emitError: () => void;
}

const m = vi.hoisted(() => ({
  configs: [] as unknown[],
  pools: [] as FakePool[],
  connect: vi.fn(),
}));

vi.mock('mssql', () => {
  class ConnectionPool {
    connected = true;
    private handlers: (() => void)[] = [];
    constructor(config: unknown) {
      m.configs.push(config);
      m.pools.push(this);
    }
    connect = async () => {
      await m.connect();
      return this;
    };
    on = (event: string, handler: () => void) => {
      if (event === 'error') this.handlers.push(handler);
    };
    close = vi.fn(async () => {
      this.connected = false;
    });
    emitError = () => {
      for (const handler of this.handlers) handler();
    };
  }
  return { default: { ConnectionPool } };
});

const ENV_KEYS = [
  'MAXIMO_DB_SERVER',
  'MAXIMO_DB_DATABASE',
  'MAXIMO_DB_USER',
  'MAXIMO_DB_PASSWORD',
  'MAXIMO_DB_PORT',
  'MAXIMO_DB_ENCRYPT',
  'MAXIMO_DB_TRUST_SERVER_CERTIFICATE',
] as const;

const SECRET = 'pw-never-shown-9f2';

function setFullEnv() {
  process.env.MAXIMO_DB_SERVER = 'mx-db.example.test';
  process.env.MAXIMO_DB_DATABASE = 'MAXDB';
  process.env.MAXIMO_DB_USER = 'fleetops_ro';
  process.env.MAXIMO_DB_PASSWORD = SECRET;
}

async function loadModule() {
  vi.resetModules();
  return import('./maximoDb');
}

const saved: Record<string, string | undefined> = {};

beforeEach(() => {
  for (const key of ENV_KEYS) {
    saved[key] = process.env[key];
    delete process.env[key];
  }
  m.configs.length = 0;
  m.pools.length = 0;
  m.connect.mockReset();
  m.connect.mockResolvedValue(undefined);
  const g = globalThis as { maximoDbPool?: unknown; maximoDbPoolPromise?: unknown };
  delete g.maximoDbPool;
  delete g.maximoDbPoolPromise;
});

afterEach(() => {
  for (const key of ENV_KEYS) {
    if (saved[key] === undefined) delete process.env[key];
    else process.env[key] = saved[key];
  }
});

describe('maximoDbState', () => {
  it('is unset when none of the four settings is present', async () => {
    const { maximoDbState } = await loadModule();
    expect(maximoDbState()).toEqual({ kind: 'unset' });
  });

  it('is unset when the settings are only blank', async () => {
    process.env.MAXIMO_DB_SERVER = '   ';
    process.env.MAXIMO_DB_USER = '';
    const { maximoDbState } = await loadModule();
    expect(maximoDbState()).toEqual({ kind: 'unset' });
  });

  it('is incomplete, naming the missing settings, when only some are present', async () => {
    process.env.MAXIMO_DB_SERVER = 'mx-db.example.test';
    process.env.MAXIMO_DB_PASSWORD = SECRET;
    const { maximoDbState } = await loadModule();
    const state = maximoDbState();
    expect(state.kind).toBe('incomplete');
    if (state.kind !== 'incomplete') return;
    expect(state.reason).toContain('MAXIMO_DB_DATABASE');
    expect(state.reason).toContain('MAXIMO_DB_USER');
    expect(state.reason).not.toContain('MAXIMO_DB_SERVER');
    expect(state.reason).not.toContain('MAXIMO_DB_PASSWORD');
    expect(state.reason).not.toContain(SECRET);
  });

  it('is ready with the driver settings when all four are present', async () => {
    setFullEnv();
    const { maximoDbState } = await loadModule();
    const state = maximoDbState();
    expect(state.kind).toBe('ready');
    if (state.kind !== 'ready') return;
    expect(state.config).toMatchObject({
      server: 'mx-db.example.test',
      database: 'MAXDB',
      user: 'fleetops_ro',
      password: SECRET,
      port: 1433,
      options: { encrypt: true, trustServerCertificate: false, useUTC: false, appName: 'FleetOps' },
    });
  });

  it('checks the server certificate unless told to trust it', async () => {
    setFullEnv();
    const { maximoDbState } = await loadModule();
    const checked = maximoDbState();
    expect(checked.kind === 'ready' && checked.config.options?.trustServerCertificate).toBe(false);
    process.env.MAXIMO_DB_TRUST_SERVER_CERTIFICATE = 'true';
    const trusted = maximoDbState();
    expect(trusted.kind === 'ready' && trusted.config.options?.trustServerCertificate).toBe(true);
  });

  it.each(['yes', 'TRUE', '1', 'on'])('trusts the server certificate for MAXIMO_DB_TRUST_SERVER_CERTIFICATE=%s', async (value) => {
    setFullEnv();
    process.env.MAXIMO_DB_TRUST_SERVER_CERTIFICATE = value;
    const { maximoDbState } = await loadModule();
    const state = maximoDbState();
    expect(state.kind === 'ready' && state.config.options?.trustServerCertificate).toBe(true);
  });

  it('keeps checking the certificate for a value it does not know', async () => {
    setFullEnv();
    process.env.MAXIMO_DB_TRUST_SERVER_CERTIFICATE = 'ture';
    const { maximoDbState } = await loadModule();
    const state = maximoDbState();
    expect(state.kind === 'ready' && state.config.options?.trustServerCertificate).toBe(false);
  });

  it('treats an all-blank password as missing', async () => {
    setFullEnv();
    process.env.MAXIMO_DB_PASSWORD = '   ';
    const { maximoDbState } = await loadModule();
    const state = maximoDbState();
    expect(state.kind).toBe('incomplete');
    expect(state.kind === 'incomplete' && state.reason).toContain('MAXIMO_DB_PASSWORD');
  });

  it('keeps the spaces of a password', async () => {
    setFullEnv();
    process.env.MAXIMO_DB_PASSWORD = ' pw with spaces ';
    const { maximoDbState } = await loadModule();
    const state = maximoDbState();
    expect(state.kind === 'ready' && state.config.password).toBe(' pw with spaces ');
  });

  it.each(['MAXIMO_DB_PORT', 'MAXIMO_DB_ENCRYPT', 'MAXIMO_DB_TRUST_SERVER_CERTIFICATE'] as const)(
    'is incomplete, not unset, when only %s is present',
    async (key) => {
      process.env[key] = key === 'MAXIMO_DB_PORT' ? '1433' : 'true';
      const { maximoDbState } = await loadModule();
      const state = maximoDbState();
      expect(state.kind).toBe('incomplete');
      expect(state.kind === 'incomplete' && state.reason).toContain('MAXIMO_DB_SERVER');
    },
  );

  it('reads Maximo datetimes as wall time, like the platform database', async () => {
    setFullEnv();
    const { maximoDbState } = await loadModule();
    const state = maximoDbState();
    expect(state.kind === 'ready' && state.config.options?.useUTC).toBe(false);
  });

  it.each(['false', '0', 'no', 'OFF'])('turns encryption off for MAXIMO_DB_ENCRYPT=%s', async (value) => {
    setFullEnv();
    process.env.MAXIMO_DB_ENCRYPT = value;
    const { maximoDbState } = await loadModule();
    const state = maximoDbState();
    expect(state.kind === 'ready' && state.config.options?.encrypt).toBe(false);
  });

  it('uses the given port', async () => {
    setFullEnv();
    process.env.MAXIMO_DB_PORT = '14330';
    const { maximoDbState } = await loadModule();
    const state = maximoDbState();
    expect(state.kind === 'ready' && state.config.port).toBe(14330);
  });

  it.each(['abc', '0', '70000', '14.5'])('is incomplete for the port %s', async (value) => {
    setFullEnv();
    process.env.MAXIMO_DB_PORT = value;
    const { maximoDbState } = await loadModule();
    const state = maximoDbState();
    expect(state.kind).toBe('incomplete');
    expect(state.kind === 'incomplete' && state.reason).toContain('MAXIMO_DB_PORT');
  });

  it('keeps the pool small so an import cannot crowd the Maximo database', async () => {
    setFullEnv();
    const { maximoDbState } = await loadModule();
    const state = maximoDbState();
    expect(state.kind === 'ready' && state.config.pool?.max).toBeLessThanOrEqual(4);
  });
});

describe('getMaximoDbPool', () => {
  it('refuses to connect when the settings are not present', async () => {
    const { getMaximoDbPool } = await loadModule();
    await expect(getMaximoDbPool()).rejects.toThrow(/MAXIMO_DB_SERVER/);
    expect(m.configs).toHaveLength(0);
  });

  it('refuses to connect when the settings are incomplete, without showing the password', async () => {
    process.env.MAXIMO_DB_SERVER = 'mx-db.example.test';
    process.env.MAXIMO_DB_PASSWORD = SECRET;
    const { getMaximoDbPool } = await loadModule();
    const error = await getMaximoDbPool().catch((e: Error) => e);
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toContain('MAXIMO_DB_USER');
    expect((error as Error).message).not.toContain(SECRET);
    expect(m.configs).toHaveLength(0);
  });

  it('connects once and shares the pool', async () => {
    setFullEnv();
    const { getMaximoDbPool } = await loadModule();
    const [a, b] = await Promise.all([getMaximoDbPool(), getMaximoDbPool()]);
    const c = await getMaximoDbPool();
    expect(a).toBe(b);
    expect(a).toBe(c);
    expect(m.configs).toHaveLength(1);
    expect(m.connect).toHaveBeenCalledTimes(1);
  });

  it('drops and closes the pool on a pool error, then connects afresh', async () => {
    setFullEnv();
    const { getMaximoDbPool } = await loadModule();
    const first = await getMaximoDbPool();
    m.pools[0].emitError();
    expect(m.pools[0].close).toHaveBeenCalledTimes(1);
    const second = await getMaximoDbPool();
    expect(second).not.toBe(first);
    expect(m.pools).toHaveLength(2);
  });

  it('ignores an error from a pool that has already been replaced', async () => {
    setFullEnv();
    const { getMaximoDbPool } = await loadModule();
    await getMaximoDbPool();
    m.pools[0].emitError();
    const current = await getMaximoDbPool();
    m.pools[0].emitError();
    expect(await getMaximoDbPool()).toBe(current);
    expect(m.pools).toHaveLength(2);
  });

  it('connects afresh when the shared pool is no longer connected', async () => {
    setFullEnv();
    const { getMaximoDbPool } = await loadModule();
    const first = await getMaximoDbPool();
    m.pools[0].connected = false;
    const second = await getMaximoDbPool();
    expect(second).not.toBe(first);
    expect(m.pools).toHaveLength(2);
  });

  it('tries again after a failed connection', async () => {
    setFullEnv();
    m.connect.mockRejectedValueOnce(new Error('Login failed'));
    const { getMaximoDbPool } = await loadModule();
    await expect(getMaximoDbPool()).rejects.toThrow('Login failed');
    await expect(getMaximoDbPool()).resolves.toBeDefined();
    expect(m.connect).toHaveBeenCalledTimes(2);
  });
});
