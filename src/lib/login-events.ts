import type { NextRequest } from 'next/server';
import { getPool, sql } from '@/lib/db';
import { getClientIp } from '@/lib/client-ip';
import { requestHost } from '@/lib/public-host';

export type LoginSurface = 'web-password';
export type LoginOutcome =
  | 'success'
  | 'bad_password'
  | 'unknown_user'
  | 'locked'
  | 'disabled'
  | 'rate_limited';

export interface LoginEvent {
  surface: LoginSurface;
  outcome: LoginOutcome;
  email: string | null;
  userId: number | null;
  ip: string;
  host: string | null;
  userAgent: string | null;
}

const UA_MAX = 512;
const IP_MAX = 64;

/** Request-derived fields, captured once per login attempt. */
export function loginContext(
  request: Pick<NextRequest, 'headers'>,
): Pick<LoginEvent, 'ip' | 'host' | 'userAgent'> {
  return {
    ip: getClientIp(request),
    host: requestHost(request.headers) || null,
    userAgent: request.headers.get('user-agent')?.slice(0, UA_MAX) ?? null,
  };
}

/**
 * Fire-and-forget audit row in fc_login_events (scripts/add-login-events.ts).
 * Never awaited on the login hot path, never throws; failures are logged
 * (repo rule: no silently swallowed errors). Write pool — this is a mutation.
 */
export function recordLoginEvent(event: LoginEvent): void {
  void (async () => {
    try {
      const pool = await getPool();
      await pool
        .request()
        .input('surface', sql.VarChar(20), event.surface)
        .input('outcome', sql.VarChar(30), event.outcome)
        .input('email', sql.NVarChar(255), event.email)
        .input('userId', sql.Int, event.userId)
        .input('ip', sql.VarChar(IP_MAX), event.ip.slice(0, IP_MAX))
        .input('host', sql.NVarChar(255), event.host)
        .input('ua', sql.NVarChar(UA_MAX), event.userAgent)
        .query(
          `INSERT INTO fc_login_events (surface, outcome, email, user_id, ip, host, user_agent)
           VALUES (@surface, @outcome, @email, @userId, @ip, @host, @ua)`,
        );
    } catch (error) {
      console.error('[login-events] insert failed:', error);
    }
  })();
}
