import type { Request as MssqlRequest } from 'mssql';
import { sql } from '@/lib/db';

export interface AuditFilters {
  module: string;
  userId: string;
  search: string;
  /** CREATE | UPDATE | DELETE. Validated at the route boundary. */
  action?: string;
  /** Name/email substring — the filter bar's "user" box, which has no user id. */
  user?: string;
  /** Inclusive lower bound as an ISO timestamp. */
  from?: string;
  /**
   * Exclusive upper bound as an ISO timestamp. The route widens a date-only
   * `to` to the following midnight so the requested day is itself included.
   */
  to?: string;
}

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
 *
 * Filters are appended in a fixed order (module, userId, search, action, user,
 * from, to) so the bind index of an existing filter never moves when a new one
 * is added below it.
 */
export function buildAuditWhere(
  req: Pick<MssqlRequest, 'input'>,
  filters: AuditFilters,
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
  if (filters.action) {
    req.input(`a${pi}`, sql.VarChar(10), filters.action);
    conditions.push(`action = @a${pi}`);
    pi++;
  }
  if (filters.user) {
    req.input(`n${pi}`, sql.VarChar(100), `%${filters.user}%`);
    // Stored user_name is often an email, so also match the person's current name.
    conditions.push(
      `(user_name LIKE @n${pi} OR user_email LIKE @n${pi} OR user_id IN (SELECT id FROM users WHERE full_name LIKE @n${pi}))`,
    );
    pi++;
  }
  if (filters.from) {
    req.input(`f${pi}`, sql.DateTime2, new Date(filters.from));
    conditions.push(`created_at >= @f${pi}`);
    pi++;
  }
  if (filters.to) {
    req.input(`t${pi}`, sql.DateTime2, new Date(filters.to));
    conditions.push(`created_at < @t${pi}`);
    pi++;
  }

  return conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
}
