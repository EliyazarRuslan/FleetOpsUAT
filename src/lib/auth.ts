import bcrypt from 'bcryptjs';
import { SignJWT, jwtVerify } from 'jose';
import { NextRequest, NextResponse } from 'next/server';
import type { AuthUser, Role } from '@/types/auth';
import { rolesOf } from '@/types/auth';
import { getPool, sql } from '@/lib/db';
import { getWebJwtSecret } from '@/lib/jwt-secrets';
import { matchedPublicHost, parsePublicHosts } from '@/lib/public-host';

import { getSessionAccount, accountPrincipal, credentialVersion } from '@/server/sessionAccount';

const COOKIE_NAME = 'fleetops_token';
const COOKIE_MAX_AGE = 60 * 60 * 8; // 8 hours — shorter than GBCR's 24h

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 12);
}

export async function comparePassword(
  password: string,
  hash: string,
): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

export async function signToken(payload: AuthUser): Promise<string> {
  const account = await getSessionAccount(payload.userId);
  if (!account || account.status !== 'active') throw new AuthError('Account disabled', 401);
  return new SignJWT({ ...accountPrincipal(account), credentialVersion: credentialVersion(account.password_hash) })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime('8h')
    .sign(getWebJwtSecret());
}

export async function verifyToken(
  token: string,
): Promise<AuthUser | null> {
  try {
    const { payload } = await jwtVerify(token, getWebJwtSecret(), { algorithms: ['HS256'] });
    const claims = payload as { type?: string; userId?: unknown; email?: unknown; role?: unknown };
    // A mobile bearer token (30-day, `type: 'mobile'`) is never a web session,
    // even in dev where both sides may share one secret.
    if (claims.type === 'mobile') return null;
    // Positive shape check: only tokens minted by signToken carry a numeric
    // userId + string email/role. Any other JWT_SECRET-signed token (e.g. the
    // SSO `state` JWT in src/app/api/auth/sso/route.ts, which is handed to
    // unauthenticated callers) must never become a session.
    if (typeof claims.userId !== 'number' || typeof claims.email !== 'string' || typeof claims.role !== 'string') return null;
    return payload as unknown as AuthUser;
  } catch {
    return null;
  }
}

/** True when the original client connection is HTTPS (direct or via proxy). */
function isHttpsRequest(request: NextRequest): boolean {
  const forwarded = request.headers.get('x-forwarded-proto');
  if (forwarded) return forwarded.split(',')[0].trim() === 'https';
  // Entra App Proxy terminates TLS externally and often hits Node over plain
  // HTTP without X-Forwarded-Proto. Public-edge Host is still HTTPS to the
  // browser — mark Secure so password/SSO cookies stick on msappproxy hosts.
  const publicHosts = parsePublicHosts(process.env.MOBILE_PUBLIC_HOSTS);
  if (matchedPublicHost(request.headers, publicHosts)) return true;
  return request.nextUrl.protocol === 'https:';
}

export function setTokenCookie(
  response: NextResponse,
  token: string,
  request?: NextRequest,
): NextResponse {
  // `Secure` cookies are silently dropped by browsers on plain-HTTP origins
  // (e.g. LAN/Tailscale-IP testing of a production build), which breaks the
  // login → bridge chain. Follow the actual request protocol when known.
  const secure = request ? isHttpsRequest(request) : process.env.NODE_ENV === 'production';
  response.cookies.set(COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax', // lax required for SSO redirect chain from Microsoft
    secure,
    maxAge: COOKIE_MAX_AGE,
    path: '/',
  });
  return response;
}

function isSecureCookie(): boolean {
  // Explicit opt-out for demos over plain HTTP (e.g. fleetopsuat.goldbell.com.sg:4010)
  if (process.env.COOKIE_SECURE === 'false') return false;
  if (process.env.COOKIE_SECURE === 'true') return true;
  return process.env.NODE_ENV === 'production';
}

export function clearTokenCookie(response: NextResponse): NextResponse {
  response.cookies.set(COOKIE_NAME, '', {
    httpOnly: true,
    sameSite: 'strict',
    secure: isSecureCookie(),
    maxAge: 0,
    path: '/',
  });
  return response;
}

export function getTokenFromRequest(request: NextRequest): string | null {
  return request.cookies.get(COOKIE_NAME)?.value || null;
}

/**
 * In-memory throttle for activity stamping. Maps userId → last stamp (ms epoch).
 * Best-effort presence tracking, not an audit trail — resetting on redeploy is
 * fine (it just means the next request re-stamps). Keyed per-process; with
 * multiple app instances each stamps independently, which only ever writes
 * *more* freshly, never staler.
 */
const lastActivityStamp = new Map<number, number>();
const ACTIVITY_STAMP_INTERVAL_MS = 60_000;
/** One-shot guard so a missing column (pre-migration) logs once, not per request. */
let activityStampColumnWarned = false;

/**
 * Fire-and-forget: stamp `users.last_activity_at` for presence tracking.
 * Throttled to at most one UPDATE per user per 60s. Never awaited in the auth
 * hot path, never throws — failures are logged, not propagated (repo rule: no
 * silently swallowed errors). Survives the column not existing yet.
 */
function stampActivity(userId: number): void {
  const now = Date.now();
  const last = lastActivityStamp.get(userId);
  if (last !== undefined && now - last < ACTIVITY_STAMP_INTERVAL_MS) return;
  // Record the attempt before the async write so concurrent requests in the
  // same window don't all fire an UPDATE.
  lastActivityStamp.set(userId, now);

  void (async () => {
    try {
      const pool = await getPool();
      await pool
        .request()
        .input('id', sql.Int, userId)
        .query('UPDATE users SET last_activity_at = GETDATE() WHERE id = @id');
    } catch (error) {
      // Likely causes: DB unreachable, or the column not migrated yet. Log the
      // column-missing case only once to avoid flooding logs before migration.
      const message = error instanceof Error ? error.message : String(error);
      const isMissingColumn = /last_activity_at/i.test(message) && /invalid column|column name/i.test(message);
      if (isMissingColumn) {
        if (!activityStampColumnWarned) {
          activityStampColumnWarned = true;
          console.error('[auth] last_activity_at column missing — run scripts/add-users-last-activity.ts. Suppressing further warnings.');
        }
      } else {
        console.error('[auth] activity stamp failed:', error);
      }
    }
  })();
}

export async function getUserFromRequest(
  request: NextRequest,
): Promise<AuthUser | null> {
  const token = getTokenFromRequest(request);
  if (!token) return null;
  const user = await verifyToken(token);
  if (!user) return null;
  try {
    const account = await getSessionAccount(user.userId);
    if (!account || account.status !== 'active') return null;
    if ((user as AuthUser & { credentialVersion?: string }).credentialVersion !== credentialVersion(account.password_hash)) return null;
    stampActivity(account.id);
    return accountPrincipal(account);
  } catch (error) {
    console.error('[auth] account lookup failed:', error);
    return null;
  }
}

export async function requireRole(
  request: NextRequest,
  allowedRoles: Role[],
): Promise<AuthUser> {
  const user = await getUserFromRequest(request);
  if (!user) {
    throw new AuthError('Not authenticated', 401);
  }
  // Union semantics — pass if ANY of the user's roles is allowed.
  const allowed = new Set(allowedRoles);
  const held = rolesOf(user);
  if (!held.some((r) => allowed.has(r))) {
    throw new AuthError('Insufficient permissions', 403);
  }
  return user;
}

export class AuthError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}
