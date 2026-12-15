import sql from 'mssql';

// Direct connection to the Maximo database itself (not the Fabric copy that
// `maxdb.ts` reads). Server only. Meant for a read-only SQL login: this app
// only ever SELECTs from Maximo here.
//
//   MAXIMO_DB_SERVER     Maximo SQL Server host
//   MAXIMO_DB_DATABASE   Maximo database name
//   MAXIMO_DB_USER       read-only SQL login
//   MAXIMO_DB_PASSWORD   its password (never logged, never sent to the browser)
//   MAXIMO_DB_PORT       default 1433
//   MAXIMO_DB_ENCRYPT    default true; false | 0 | no | off turns TLS off
//   MAXIMO_DB_TRUST_SERVER_CERTIFICATE
//                        default false (the server certificate is checked);
//                        true | 1 | yes | on accepts a self-signed certificate
//
// All four of server, database, user and password must be present. A
// half-filled set is reported as incomplete, naming what is missing.

const REQUIRED = ['MAXIMO_DB_SERVER', 'MAXIMO_DB_DATABASE', 'MAXIMO_DB_USER', 'MAXIMO_DB_PASSWORD'] as const;
type RequiredKey = (typeof REQUIRED)[number];
const OPTIONAL = ['MAXIMO_DB_PORT', 'MAXIMO_DB_ENCRYPT', 'MAXIMO_DB_TRUST_SERVER_CERTIFICATE'] as const;

const DEFAULT_PORT = 1433;
const MAX_PORT = 65535;
/** Small on purpose: a FleetOps import must not crowd the live Maximo database. */
const POOL_MAX = 4;
const REQUEST_TIMEOUT_MS = 120_000;
const CONNECTION_TIMEOUT_MS = 15_000;
const IDLE_TIMEOUT_MS = 30_000;
/** Shown to the Maximo DBA in the session list. */
const APP_NAME = 'FleetOps';

const OFF = /^(0|false|no|off)$/i;
const ON = /^(1|true|yes|on)$/i;

export type MaximoDbState =
  | { kind: 'unset' }
  | { kind: 'incomplete'; reason: string }
  | { kind: 'ready'; config: sql.config };

function envText(key: string): string {
  return (process.env[key] ?? '').trim();
}

function readRequired(): Record<RequiredKey, string> {
  const password = process.env.MAXIMO_DB_PASSWORD ?? '';
  return {
    MAXIMO_DB_SERVER: envText('MAXIMO_DB_SERVER'),
    MAXIMO_DB_DATABASE: envText('MAXIMO_DB_DATABASE'),
    MAXIMO_DB_USER: envText('MAXIMO_DB_USER'),
    // A password may start or end with a space, so it is not trimmed: only "all blank" counts as missing.
    MAXIMO_DB_PASSWORD: password.trim() ? password : '',
  };
}

/** The port, or null when MAXIMO_DB_PORT is not a whole number from 1 to 65535. */
function readPort(): number | null {
  const raw = envText('MAXIMO_DB_PORT');
  if (!raw) return DEFAULT_PORT;
  if (!/^\d+$/.test(raw)) return null;
  const port = Number(raw);
  return port >= 1 && port <= MAX_PORT ? port : null;
}

function buildConfig(values: Record<RequiredKey, string>, port: number): sql.config {
  return {
    server: values.MAXIMO_DB_SERVER,
    database: values.MAXIMO_DB_DATABASE,
    user: values.MAXIMO_DB_USER,
    password: values.MAXIMO_DB_PASSWORD,
    port,
    options: {
      // On unless clearly switched off: a mistyped value keeps TLS.
      encrypt: !OFF.test(envText('MAXIMO_DB_ENCRYPT')),
      // Off unless clearly switched on: a mistyped value keeps the certificate check.
      trustServerCertificate: ON.test(envText('MAXIMO_DB_TRUST_SERVER_CERTIFICATE')),
      // Maximo datetime columns hold Singapore wall time; read them as such
      // so a value written to the platform database is the same wall time.
      useUTC: false,
      appName: APP_NAME,
    },
    pool: { max: POOL_MAX, min: 0, idleTimeoutMillis: IDLE_TIMEOUT_MS },
    requestTimeout: REQUEST_TIMEOUT_MS,
    connectionTimeout: CONNECTION_TIMEOUT_MS,
  };
}

/** Whether the direct Maximo connection is unset, half-filled (with the reason) or ready. */
export function maximoDbState(): MaximoDbState {
  const values = readRequired();
  const missing = REQUIRED.filter((key) => !values[key]);
  const anyOptional = OPTIONAL.some((key) => envText(key));
  if (missing.length === REQUIRED.length && !anyOptional) return { kind: 'unset' };
  if (missing.length > 0) {
    return { kind: 'incomplete', reason: `Maximo database connection is incomplete: ${missing.join(', ')} not set` };
  }
  const port = readPort();
  if (port === null) {
    return { kind: 'incomplete', reason: 'Maximo database connection is incomplete: MAXIMO_DB_PORT is not a port number' };
  }
  return { kind: 'ready', config: buildConfig(values, port) };
}

const globalForMaximoDb = globalThis as unknown as {
  maximoDbPool: sql.ConnectionPool | undefined;
  maximoDbPoolPromise: Promise<sql.ConnectionPool> | undefined;
};

/** Stop sharing `pool` (only if it is still the shared one) and close it. */
function retirePool(pool: sql.ConnectionPool): void {
  if (globalForMaximoDb.maximoDbPool === pool) {
    globalForMaximoDb.maximoDbPool = undefined;
    globalForMaximoDb.maximoDbPoolPromise = undefined;
  }
  // The pool is already unusable; a failing close changes nothing for the next caller, who connects afresh.
  pool.close().catch((err: Error) => {
    console.error('[maximo-db] closing a retired pool failed:', err.message);
  });
}

function connect(config: sql.config): Promise<sql.ConnectionPool> {
  const connecting = new sql.ConnectionPool(config)
    .connect()
    .then((pool) => {
      globalForMaximoDb.maximoDbPool = pool;
      pool.on('error', () => retirePool(pool));
      return pool;
    })
    .catch((err) => {
      if (globalForMaximoDb.maximoDbPoolPromise === connecting) globalForMaximoDb.maximoDbPoolPromise = undefined;
      throw err;
    });
  globalForMaximoDb.maximoDbPoolPromise = connecting;
  return connecting;
}

/** The shared pool on the Maximo database. Throws when the settings are unset or incomplete. */
export async function getMaximoDbPool(): Promise<sql.ConnectionPool> {
  const state = maximoDbState();
  if (state.kind === 'unset') {
    throw new Error(`Maximo database connection is not set (${REQUIRED.join(', ')})`);
  }
  if (state.kind === 'incomplete') throw new Error(state.reason);

  const shared = globalForMaximoDb.maximoDbPool;
  if (shared?.connected) return shared;
  if (shared) retirePool(shared);
  return globalForMaximoDb.maximoDbPoolPromise ?? connect(state.config);
}
