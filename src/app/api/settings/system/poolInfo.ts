/**
 * Non-sensitive facts about a DB pool for Settings → System Info.
 *
 * Deliberately omits the host (server/IP) and the login name: both are
 * reconnaissance data and must never reach the browser. Passwords are never read.
 */
export interface PublicPoolInfo {
  database: string | null;
  encrypt: boolean;
}

export function poolInfo(prefix: 'DB' | 'PLATFORM'): PublicPoolInfo {
  return {
    database: process.env[`${prefix}_DATABASE`] || process.env[`${prefix}_NAME`] || null,
    encrypt: !/^(0|false|no|off)$/i.test(process.env[`${prefix}_ENCRYPT`] ?? 'true'),
  };
}
