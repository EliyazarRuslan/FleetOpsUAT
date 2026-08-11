import sql from 'mssql';

/**
 * Raw MSSQL connection pools.
 *
 * writePool — DB_* vars (WriteUser) — auth routes, user mutations
 * readPool  — PLATFORM_* vars (ReadUser) — operational read queries
 */

function buildConfig(prefix: 'DB' | 'PLATFORM'): sql.config {
  return {
    server: process.env[`${prefix}_SERVER`] || '',
    database: process.env[`${prefix}_DATABASE`] || process.env[`${prefix}_NAME`] || '',
    user: process.env[`${prefix}_USER`] || '',
    password: process.env[`${prefix}_PASSWORD`],
    port: parseInt(process.env[`${prefix}_PORT`] || '1433'),
    options: {
      // Encrypt the connection (TLS). Env-driven so deployments can opt out for
      // legacy relays; defaults ON. trustServerCertificate stays true to allow
      // self-signed certs on the internal SQL host.
      encrypt: !/^(0|false|no|off)$/i.test(process.env[`${prefix}_ENCRYPT`] ?? 'true'),
      trustServerCertificate: true,
      // datetime columns hold Singapore wall time (GETDATE() on an SGT-clocked
      // SQL Server). The driver default (useUTC: true) would read them as UTC
      // and shift every displayed time +8h once the UI formats to Asia/Singapore.
      // The app processes also run in SGT, so local interpretation is correct.
      useUTC: false,
    },
    pool: {
      max: 10,
      min: 0,
      idleTimeoutMillis: 30000,
    },
    requestTimeout: 30000,
    connectionTimeout: 15000,
  };
}

const globalForDb = globalThis as unknown as {
  writePool: sql.ConnectionPool | undefined;
  writePoolPromise: Promise<sql.ConnectionPool> | undefined;
  readPool: sql.ConnectionPool | undefined;
  readPoolPromise: Promise<sql.ConnectionPool> | undefined;
};

async function connectPool(
  key: 'writePool' | 'readPool',
  promiseKey: 'writePoolPromise' | 'readPoolPromise',
  config: sql.config,
): Promise<sql.ConnectionPool> {
  if (globalForDb[key]?.connected) {
    return globalForDb[key];
  }

  if (globalForDb[promiseKey]) {
    return globalForDb[promiseKey];
  }

  globalForDb[promiseKey] = new sql.ConnectionPool(config)
    .connect()
    .then((pool) => {
      globalForDb[key] = pool;
      pool.on('error', () => {
        globalForDb[key] = undefined;
        globalForDb[promiseKey] = undefined;
      });
      return pool;
    })
    .catch((err) => {
      globalForDb[promiseKey] = undefined;
      throw err;
    });

  return globalForDb[promiseKey];
}

/** Write pool (WriteUser) — auth, user mutations */
export async function getPool(): Promise<sql.ConnectionPool> {
  const config = buildConfig('DB');
  if (!config.password) throw new Error('DB_PASSWORD environment variable is required');
  if (!config.server) throw new Error('DB_SERVER environment variable is required');
  return connectPool('writePool', 'writePoolPromise', config);
}

/** Read pool (ReadUser) — operational queries, dashboards */
export async function getReadPool(): Promise<sql.ConnectionPool> {
  const config = buildConfig('PLATFORM');
  if (!config.password) throw new Error('PLATFORM_PASSWORD environment variable is required');
  if (!config.server) throw new Error('PLATFORM_SERVER environment variable is required');
  return connectPool('readPool', 'readPoolPromise', config);
}

export { sql };
