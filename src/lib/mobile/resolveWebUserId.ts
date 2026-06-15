import { getReadPool, sql } from '@/lib/db';

/**
 * Resolve the web `users.id` for a mobile user's email (they always match).
 *
 * Shared by the mobile rental routes (check-out, check-in, exchange, pickup) so
 * `performed_by` is consistently the web user id rather than a duplicated
 * inline lookup. Returns `null` when there is no matching account or on any
 * lookup error.
 */
export async function resolveWebUserId(email: string): Promise<number | null> {
  try {
    const pool = await getReadPool();
    const result = await pool
      .request()
      .input('email', sql.VarChar(255), email.toLowerCase())
      .query<{ id: number }>(`SELECT TOP 1 id FROM users WHERE LOWER(email) = @email`);
    return result.recordset[0]?.id ?? null;
  } catch {
    return null;
  }
}
