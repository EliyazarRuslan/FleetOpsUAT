import bcrypt from 'bcryptjs';
import { SignJWT, jwtVerify } from 'jose';
import { NextRequest, NextResponse } from 'next/server';
import type { AuthUser, Role } from '@/types/auth';
import { rolesOf } from '@/types/auth';

function getJwtSecret(): Uint8Array {
  const raw = process.env.JWT_SECRET;
  if (!raw || raw.length < 32) {
    throw new Error('JWT_SECRET must be set and at least 32 characters');
  }
  return new TextEncoder().encode(raw);
}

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
  return new SignJWT(payload as unknown as Record<string, unknown>)
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime('8h')
    .sign(getJwtSecret());
}

export async function verifyToken(
  token: string,
): Promise<AuthUser | null> {
  try {
    const { payload } = await jwtVerify(token, getJwtSecret());
    return payload as unknown as AuthUser;
  } catch {
    return null;
  }
}

/** True when the original client connection is HTTPS (direct or via proxy). */
function isHttpsRequest(request: NextRequest): boolean {
  const forwarded = request.headers.get('x-forwarded-proto');
  if (forwarded) return forwarded.split(',')[0].trim() === 'https';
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

export async function getUserFromRequest(
  request: NextRequest,
): Promise<AuthUser | null> {
  const token = getTokenFromRequest(request);
  if (!token) return null;
  return verifyToken(token);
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
