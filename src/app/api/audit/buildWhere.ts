import type { Request as MssqlRequest } from 'mssql';
import { sql } from '@/lib/db';

/**
 * Bind dynamic audit-log filters onto a freshly-built `mssql.Request` and
 * return the matching WHERE clause.
 *
 * The bug this guards against: the data query and the count query are two
 * separate `mssql.Request` objects, but they execute the same WHERE clause.
 * Earlier versions used hand-rolled bind names (`m0`, `u1`, `q2`) for the
 * count request that diverged from the data request when only some filters
 * were active — producing SQL bind errors at runtime. Both queries now reuse
 * this helper so the parameter-name space is always identical.
 */
export function buildAuditWhere(
  req: Pick<MssqlRequest, 'input'>,
  filters: { module: string; userId: string; search: string },
): string {
  const conditions: string[] = [];
  let pi = 0;

  if (filters.module) {
    req.input(`m${pi}`, sql.VarChar(50), filters.module);
    conditions.push(`module = @m${pi}`);
    pi++;
  }
  if (filters.userId) {
    req.input(`u${pi}`, sql.Int, parseInt(filters.userId, 10));
    conditions.push(`user_id = @u${pi}`);
    pi++;
  }
  if (filters.search) {
    req.input(`q${pi}`, sql.VarChar(100), `%${filters.search}%`);
    conditions.push(
      `(record_id LIKE @q${pi} OR summary LIKE @q${pi} OR user_name LIKE @q${pi} OR field_name LIKE @q${pi})`,
    );
    pi++;
  }

  return conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
}
