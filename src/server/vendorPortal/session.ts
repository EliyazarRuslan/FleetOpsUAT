// Vendor portal session (spec §9, §15): HS256 JWT type 'vendor' in an httpOnly,
// Secure, SameSite=Strict cookie. Every request re-reads the user row so a
// password reset (credential_version bump) or deactivation revokes instantly.
//
// The revocation lookup uses the WRITE pool on purpose: the read pool is
// configured independently (PLATFORM_*) and may point at a lagging replica,
// which would let a just-revoked token keep working until it caught up.
import { SignJWT, jwtVerify } from 'jose';
import type { NextRequest, NextResponse } from 'next/server';
import { getPool } from '@/lib/db';
import { getVendorJwtSecret } from '@/lib/jwt-secrets';
import { hasVendorPortalSchema } from './schema';
import { findVendorUserForSession, type VendorSessionUser } from './users';

export const VENDOR_COOKIE = 'fleetops_vendor';
const ABSOLUTE_TTL_S = 7 * 24 * 3600;

export interface VendorPrincipal {
  vendorUserId: string;
  vendorId: string;
  username: string;
  displayName: string;
  mustChangePassword: boolean;
}

export const vendorPortalEnabled = (): boolean => process.env.VENDOR_PORTAL_ENABLED === '1';

export async function signVendorToken(u: Pick<VendorSessionUser, 'id' | 'vendorId' | 'credentialVersion'>): Promise<string> {
  return new SignJWT({ type: 'vendor', vid: u.vendorId, cv: u.credentialVersion })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(u.id)
    .setIssuedAt()
    .setExpirationTime(`${ABSOLUTE_TTL_S}s`)
    .sign(getVendorJwtSecret());
}

type Claims = { type?: unknown; vid?: unknown; cv?: unknown; sub?: string };

async function readClaims(token: string, secret: Uint8Array): Promise<Claims | null> {
  try {
    const { payload } = await jwtVerify(token, secret, { algorithms: ['HS256'] });
    return payload as Claims;
  } catch {
    return null; // bad signature, expired, malformed — an ordinary anonymous request
  }
}

async function resolvePrincipal(token: string): Promise<VendorPrincipal | null> {
  const claims = await readClaims(token, getVendorJwtSecret());
  if (!claims || claims.type !== 'vendor' || typeof claims.sub !== 'string') return null;
  if (typeof claims.vid !== 'string' || typeof claims.cv !== 'number') return null;
  const pool = await getPool();
  if (!(await hasVendorPortalSchema(pool))) return null;
  const user = await findVendorUserForSession(pool, claims.sub);
  if (!user || !user.active || user.credentialVersion !== claims.cv || user.vendorId !== claims.vid) return null;
  return {
    vendorUserId: user.id,
    vendorId: user.vendorId,
    username: user.username,
    displayName: user.displayName,
    mustChangePassword: user.mustChangePassword,
  };
}

/** The authenticated vendor, or null. Fails closed: config or DB errors deny access. */
export async function verifyVendorRequest(req: Pick<NextRequest, 'cookies'>): Promise<VendorPrincipal | null> {
  if (!vendorPortalEnabled()) return null;
  const token = req.cookies.get(VENDOR_COOKIE)?.value;
  if (!token) return null;
  try {
    return await resolvePrincipal(token);
  } catch (err) {
    console.error('[vendor-portal] session check failed:', err instanceof Error ? err.message : String(err));
    return null;
  }
}

export function setVendorCookie(res: NextResponse, token: string): void {
  res.cookies.set(VENDOR_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    path: '/',
    maxAge: ABSOLUTE_TTL_S,
  });
}

export function clearVendorCookie(res: NextResponse): void {
  res.cookies.set(VENDOR_COOKIE, '', {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    path: '/',
    maxAge: 0,
  });
}
