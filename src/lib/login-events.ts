import type { NextRequest } from 'next/server';
import { getPool, sql } from '@/lib/db';
import { getClientIp } from '@/lib/client-ip';
import { matchedPublicHost, parsePublicHosts } from '@/lib/public-host';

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
const HOST_MAX = 255;
const LOG_THROTTLE_MS = 60_000;

/** Host header, normalized the same way public-host.ts normalizes candidates (trim/lowercase/strip port). */
function rawHost(headers: Headers): string {
  const host = headers.get('host');
  return host ? host.trim().toLowerCase().replace(/:\d+$/, '') : '';
}

// Throttled failure logging — recordLoginEvent runs on the login hot path, so
// a Redis/db blip that starts failing every insert must not turn into a
// console.error per request. Mirrors warnThrottled in src/lib/rate-limit.ts.
let lastErrorLogAt = 0;
let suppressedErrors = 0;

function logInsertFailure(error: unknown): void {
  const now = Date.now();
  if (now - lastErrorLogAt < LOG_THROTTLE_MS) {
    suppressedErrors++;
    return;
  }
  const suffix = suppressedErrors > 0 ? ` (${suppressedErrors} more suppressed in the last minute)` : '';
  lastErrorLogAt = now;
  suppressedErrors = 0;
  console.error(`[login-events] insert failed${suffix}:`, error);
}

/**
 * Request-derived fields, captured once per login attempt.
 *
 * host: the configured public hostname this request MATCHED (never a
 * client-supplied X-Forwarded-Host — see src/lib/public-host.ts), falling
 * back to the raw Host header when no public host is configured or matched.
 * A spoofed X-Forwarded-Host can therefore never appear in the audit row.
 */
export function loginContext(
  request: Pick<NextRequest, 'headers'>,
): Pick<LoginEvent, 'ip' | 'host' | 'userAgent'> {
  const publicHosts = parsePublicHosts(process.env.MOBILE_PUBLIC_HOSTS);
  const matched = matchedPublicHost(request.headers, publicHosts);
  const host = (matched ?? rawHost(request.headers)).slice(0, HOST_MAX);
  return {
    ip: getClientIp(request),
    host: host || null,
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
      logInsertFailure(error);
    }
  })();
}
