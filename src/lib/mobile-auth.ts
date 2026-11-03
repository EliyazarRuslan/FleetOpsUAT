/**
 * Mobile authentication helpers.
 *
 * - Reuses bcryptjs + jose from src/lib/auth.ts (same lib, different claims/expiry).
 * - JWT secret: src/lib/jwt-secrets.ts (MOBILE_JWT_SECRET, dev fallback JWT_SECRET;
 *   production refuses to start unless isolated).
 * - Token lifetime: 30 days (mobile clients run for long stretches between logins).
 * - Token type: 'mobile' — never accept these on the web routes and vice versa.
 */

import bcrypt from 'bcryptjs';
import { SignJWT, jwtVerify } from 'jose';
import type { NextRequest } from 'next/server';
import { db } from '@/server/db';
import type { MobileUser } from '@prisma/client';
import { getMobileJwtSecret } from '@/lib/jwt-secrets';

import {
  canAccessMobileApp,
  credentialVersion,
  currentMobileRole,
  getLinkedWebAccount,
} from '@/server/sessionAccount';

export interface MobilePayload {
  sub: string; // mobileUser.id
  email: string;
  role: string;
  type: 'mobile';
  credentialVersion: string;
}

const MOBILE_TOKEN_EXPIRY = '30d';

export async function comparePassword(
  plain: string,
  hash: string,
): Promise<boolean> {
  return bcrypt.compare(plain, hash);
}

export async function signMobileToken(user: MobileUser): Promise<string> {
  const account = await getLinkedWebAccount(user.email);
  if (!user.active || (account && !canAccessMobileApp(account))) {
    throw new Error('Account is not authorized for mobile access');
  }
  const payload: MobilePayload = {
    sub: user.id,
    email: user.email,
    role: currentMobileRole(account, user.role),
    type: 'mobile',
    credentialVersion: credentialVersion(user.passwordHash, account?.password_hash ?? ''),
  };

  return new SignJWT(payload as unknown as Record<string, unknown>)
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime(MOBILE_TOKEN_EXPIRY)
    .sign(getMobileJwtSecret());
}

export async function verifyMobileToken(
  token: string,
): Promise<MobilePayload | null> {
  try {
    const { payload } = await jwtVerify(token, getMobileJwtSecret(), { algorithms: ['HS256'] });
    if ((payload as { type?: string }).type !== 'mobile') return null;
    return payload as unknown as MobilePayload;
  } catch {
    return null;
  }
}

function getBearerToken(request: NextRequest): string | null {
  const header = request.headers.get('authorization') || request.headers.get('Authorization');
  if (!header) return null;
  const [scheme, token] = header.split(' ');
  if (!scheme || scheme.toLowerCase() !== 'bearer' || !token) return null;
  return token.trim();
}

/**
 * Resolve the mobile user for the current request. Returns null on:
 *  - missing/malformed Authorization header
 *  - invalid/expired token
 *  - user no longer exists or is inactive
 *  - any DB error
 */
export async function getMobileUserFromRequest(
  request: NextRequest,
): Promise<MobileUser | null> {
  const token = getBearerToken(request);
  if (!token) return null;

  const payload = await verifyMobileToken(token);
  if (!payload) return null;

  try {
    const user = await db.mobileUser.findUnique({ where: { id: payload.sub } });
    if (!user || !user.active) return null;
    const account = await getLinkedWebAccount(user.email);
    if (account && !canAccessMobileApp(account)) return null;
    if (payload.credentialVersion !== credentialVersion(user.passwordHash, account?.password_hash ?? '')) return null;
    return { ...user, role: currentMobileRole(account, user.role) };
  } catch (error) {
    console.error('[mobile-auth] account lookup failed:', error);
    return null;
  }
}
