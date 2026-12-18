/**
 * Write-pool connection for seeding and cleanup, built from `.env.local` the
 * same way `src/lib/db.ts` does. Never prints the connection settings.
 */
import { config as loadEnv } from 'dotenv';
import sql from 'mssql';

loadEnv({ path: '.env.local', quiet: true });

export { sql };

export async function connect(): Promise<sql.ConnectionPool> {
  const server = process.env.DB_SERVER ?? '';
  if (!server || !process.env.DB_PASSWORD) throw new Error('DB_SERVER / DB_PASSWORD missing from .env.local');
  return new sql.ConnectionPool({
    server,
    database: process.env.DB_NAME ?? '',
    user: process.env.DB_USER ?? '',
    password: process.env.DB_PASSWORD,
    port: Number(process.env.DB_PORT || 1433),
    options: {
      encrypt: !/^(0|false|no|off)$/i.test(process.env.DB_ENCRYPT ?? 'true'),
      trustServerCertificate: true,
    },
    connectionTimeout: 15000,
    requestTimeout: 30000,
  }).connect();
}

/** Refuses anything but the UAT database the worktree is meant to use. */
export function assertUatTarget(): void {
  const server = (process.env.DB_SERVER ?? '').toUpperCase();
  if (!server.startsWith('GBWH03V')) throw new Error('Refusing to touch a database other than UAT (GBWH03V).');
}
