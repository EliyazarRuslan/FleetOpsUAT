/**
 * Mobile authentication helpers.
 *
 * - Reuses bcryptjs + jose from src/lib/auth.ts (same lib, different claims/expiry).
 * - JWT secret strategy: uses MOBILE_JWT_SECRET if set (>= 32 chars), otherwise
 *   falls back to JWT_SECRET. This keeps dev simple while allowing prod to
 *   isolate mobile tokens from the web cookie JWT.
 * - Token lifetime: 30 days (mobile clients run for long stretches between logins).
 * - Token type: 'mobile' — never accept these on the web routes and vice versa.
 */

import bcrypt from 'bcryptjs';
import { SignJWT, jwtVerify } from 'jose';
import type { NextRequest } from 'next/server';
import { db } from '@/server/db';
import type { MobileUser } from '@prisma/client';

export interface MobilePayload {
  sub: string; // mobileUser.id
  email: string;
  role: string;
  type: 'mobile';
}

const MOBILE_TOKEN_EXPIRY = '30d';

function getMobileJwtSecret(): Uint8Array {
  // Prefer MOBILE_JWT_SECRET; fall back to JWT_SECRET. Must be >= 32 chars for HS256 safety.
  const raw = process.env.MOBILE_JWT_SECRET || process.env.JWT_SECRET;
  if (!raw || raw.length < 32) {
    throw new Error(
      'MOBILE_JWT_SECRET (or JWT_SECRET fallback) must be set and at least 32 characters',
    );
  }
  return new TextEncoder().encode(raw);
}

export async function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, 12);
}

export async function comparePassword(
  plain: string,
  hash: string,
): Promise<boolean> {
  return bcrypt.compare(plain, hash);
}

export async function signMobileToken(user: MobileUser): Promise<string> {
  const payload: MobilePayload = {
    sub: user.id,
    email: user.email,
    role: user.role,
    type: 'mobile',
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
    const { payload } = await jwtVerify(token, getMobileJwtSecret());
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
    return user;
  } catch {
    return null;
  }
}
