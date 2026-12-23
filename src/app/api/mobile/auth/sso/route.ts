import {
  canAccessMobileApp,
  currentMobileRole,
  getLinkedWebAccount,
} from '@/server/sessionAccount';
import { pickMobileFullName } from '@/server/mobileDisplayName';
/**
 * Mobile SSO endpoint.
 *
 * Accepts an Azure AD id_token obtained natively by the mobile app via MSAL,
 * verifies it against Microsoft's JWKS (issuer + audience + tenant pinned to
 * env), upserts a MobileUser keyed on the verified email, and returns the
 * standard mobile JWT envelope so the client can reuse the same session
 * plumbing as password login.
 *
 * Flow:
 *   POST { idToken: string }
 *     → verify with jose.createRemoteJWKSet against tenant-specific keys
 *     → enforce iss === https://login.microsoftonline.com/<tenant>/v2.0
 *     → enforce aud === AZURE_AD_CLIENT_ID
 *     → upsert MobileUser by email
 *     → return { token, user }
 */

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { db } from '@/server/db';
import { signMobileToken } from '@/lib/mobile-auth';
import { MOBILE_SSO_LIMIT } from '@/lib/login-limits';
import { checkRateLimit } from '@/lib/rate-limit';
import { getClientIp } from '@/lib/client-ip';

const TENANT_ID = process.env.AZURE_AD_TENANT_ID;
const CLIENT_ID = process.env.AZURE_AD_CLIENT_ID;
const DEFAULT_MOBILE_ROLE = 'FIELD_OFFICER';

const ssoSchema = z.object({
  idToken: z.string().min(1).max(4096),
});

// Lazy JWKS — created once per server lifetime when SSO env is configured.
// jose caches keys internally with cooldown to avoid hammering Microsoft.
let jwks: ReturnType<typeof createRemoteJWKSet> | null = null;
function getJwks() {
  if (!TENANT_ID) throw new Error('AZURE_AD_TENANT_ID not configured');
  if (!jwks) {
    jwks = createRemoteJWKSet(
      new URL(`https://login.microsoftonline.com/${TENANT_ID}/discovery/v2.0/keys`),
    );
  }
  return jwks;
}

interface AzureIdTokenClaims {
  iss?: string;
  aud?: string;
  tid?: string;
  oid?: string;
  email?: string;
  preferred_username?: string;
  upn?: string;
  name?: string;
}

export async function POST(request: NextRequest) {
  try {
    if (!TENANT_ID || !CLIENT_ID) {
      return NextResponse.json(
        { success: false, error: 'SSO not configured on server' },
        { status: 500 },
      );
    }

    const ip = getClientIp(request);
    const ipLimit = await checkRateLimit(`mobile-sso:ip:${ip}`, MOBILE_SSO_LIMIT);
    if (!ipLimit.allowed) {
      return NextResponse.json(
        { success: false, error: 'Too many SSO attempts. Try again later.' },
        {
          status: 429,
          headers: { 'Retry-After': String(Math.ceil(ipLimit.resetIn / 1000)) },
        },
      );
    }

    const body = await request.json().catch(() => null);
    if (!body) {
      return NextResponse.json(
        { success: false, error: 'Invalid request body' },
        { status: 400 },
      );
    }

    const parsed = ssoSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: 'Invalid idToken' },
        { status: 400 },
      );
    }

    let claims: AzureIdTokenClaims;
    try {
      const { payload } = await jwtVerify(parsed.data.idToken, getJwks(), {
        issuer: `https://login.microsoftonline.com/${TENANT_ID}/v2.0`,
        audience: CLIENT_ID,
      });
      claims = payload as AzureIdTokenClaims;
    } catch (e) {
      console.warn('[mobile-sso] id_token verification failed:', (e as Error).message);
      return NextResponse.json(
        { success: false, error: 'Invalid or expired SSO token' },
        { status: 401 },
      );
    }

    if (claims.tid !== TENANT_ID) {
      return NextResponse.json(
        { success: false, error: 'Token tenant mismatch' },
        { status: 401 },
      );
    }

    const rawEmail =
      claims.email || claims.preferred_username || claims.upn || '';
    const email = rawEmail.trim().toLowerCase();
    if (!email || !email.includes('@')) {
      return NextResponse.json(
        { success: false, error: 'SSO token missing email claim' },
        { status: 400 },
      );
    }

    // Upsert MobileUser. Password hash kept non-null with sentinel — SSO users
    // cannot log in via /api/mobile/auth/login because comparePassword on the
    // sentinel will always fail.
    const SSO_SENTINEL = 'sso:azure-ad';
    const linkedAccount = await getLinkedWebAccount(email);
    const existingMobile = await db.mobileUser.findUnique({ where: { email } });
    if (!linkedAccount || !canAccessMobileApp(linkedAccount)) {
      return NextResponse.json(
        { success: false, error: 'Account is not authorized for mobile access' },
        { status: 403 },
      );
    }
    if (existingMobile && !existingMobile.active) {
      return NextResponse.json({ success: false, error: 'Account disabled' }, { status: 401 });
    }

    // Web Users name wins; a shared account's Entra "CCR_1634" never clobbers it.
    const fullName = pickMobileFullName({
      email,
      webFullName: linkedAccount?.full_name,
      existing: existingMobile?.fullName,
      ssoName: claims.name,
    });

    const user = await db.mobileUser.upsert({
      where: { email },
      update: {
        fullName,
        lastLoginAt: new Date(),
      },
      create: {
        email,
        fullName,
        passwordHash: SSO_SENTINEL,
        role: DEFAULT_MOBILE_ROLE,
        active: true,
        lastLoginAt: new Date(),
      },
    });

    if (!user.active) {
      return NextResponse.json(
        { success: false, error: 'Account disabled' },
        { status: 401 },
      );
    }

    const token = await signMobileToken(user);

    return NextResponse.json({
      success: true,
      data: {
        token,
        user: {
          id: user.id,
          email: user.email,
          fullName: user.fullName,
          role: currentMobileRole(linkedAccount, user.role),
        },
      },
    });
  } catch (error) {
    console.error('[mobile-sso] Error:', error);
    return NextResponse.json(
      { success: false, error: 'An unexpected error occurred' },
      { status: 500 },
    );
  }
}
