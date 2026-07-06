import sql from 'mssql';
import { buildFabricSqlConfig, usesFabricPasswordAuth } from './fabric-auth';

const globalForDb = globalThis as unknown as {
  maxPool: sql.ConnectionPool | undefined;
  maxPoolPromise: Promise<sql.ConnectionPool> | undefined;
  maxTokenExpiry: number;
};

async function buildConfig(): Promise<sql.config> {
  const fabric = await buildFabricSqlConfig();
  return {
    ...fabric,
    pool: { max: 10, min: 0, idleTimeoutMillis: 30000 },
    requestTimeout: 120000,
    connectionTimeout: 15000,
  };
}

export async function getMaxPool(): Promise<sql.ConnectionPool> {
  const now = Date.now();
  const poolTtlMs = usesFabricPasswordAuth() ? 12 * 60 * 60 * 1000 : 45 * 60 * 1000;
  if (globalForDb.maxPool?.connected && globalForDb.maxTokenExpiry > now) {
    return globalForDb.maxPool;
  }

  // Close stale pool if token expired
  if (globalForDb.maxPool?.connected) {
    try { await globalForDb.maxPool.close(); } catch { /* ignore */ }
    globalForDb.maxPool = undefined;
    globalForDb.maxPoolPromise = undefined;
  }

  if (globalForDb.maxPoolPromise) {
    return globalForDb.maxPoolPromise;
  }

  globalForDb.maxPoolPromise = buildConfig()
    .then((config) => new sql.ConnectionPool(config).connect())
    .then((pool) => {
      globalForDb.maxPool = pool;
      globalForDb.maxTokenExpiry = now + poolTtlMs;
      pool.on('error', () => {
        globalForDb.maxPool = undefined;
        globalForDb.maxPoolPromise = undefined;
      });
      return pool;
    })
    .catch((err) => {
      globalForDb.maxPoolPromise = undefined;
      throw err;
    });

  return globalForDb.maxPoolPromise;
}
