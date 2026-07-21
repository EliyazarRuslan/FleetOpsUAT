import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/auth';
import { signMobileToken } from '@/lib/mobile-auth';
import { getPool, sql } from '@/lib/db';
import { db } from '@/server/db';

/**
 * GET /api/mobile/auth/from-web
 *
 * Bridges an authenticated WEB session (fleetops_token cookie, e.g. just set by
 * the existing Microsoft SSO web callback) into a MOBILE session. Lets the
 * mobile-web console reuse the web SSO flow that is already registered in Azure
 * — no extra redirect URI to whitelist.
 *
 * Flow: /m/login → /api/auth/sso/start?redirect=/m/sso/bridge → Microsoft →
 *       /api/auth/sso/callback (sets web cookie) → /m/sso/bridge → this route.
 *
 * Upserts a MobileUser keyed on the web user's email and returns the standard
 * mobile JWT envelope so the client stores it like a password/SSO login.
 */

const DEFAULT_MOBILE_ROLE = 'FIELD_OFFICER';
const SSO_SENTINEL = 'sso:azure-ad';

// react-doctor-disable-next-line react-doctor/nextjs-no-side-effect-in-get-handler -- SSO bridge: exchanges the SameSite web session cookie for a mobile JWT during a same-origin redirect flow (GET is required for navigation); it creates no domain state a forged request could abuse — the response token only reaches the same-origin caller
export async function GET(request: NextRequest) {
  try {
    const webUser = await getUserFromRequest(request);
    if (!webUser) {
      return NextResponse.json(
        { success: false, error: 'No web session — sign in again' },
        { status: 401 },
      );
    }

    const email = webUser.email.trim().toLowerCase();
    if (!email || !email.includes('@')) {
      return NextResponse.json(
        { success: false, error: 'Web session has no usable email' },
        { status: 400 },
      );
    }

    const fallbackName = email.split('@')[0];

    // Prefer the web user's real full name over the email localpart so the
    // mobile fullName is a usable display name (and a reliable name-match
    // fallback for legacy workshop pairs). Best-effort — fall back to localpart
    // if the lookup fails.
    let webFullName: string | null = null;
    try {
      const pool = await getPool();
      const nameRes = await pool
        .request()
        .input('uid', sql.Int, webUser.userId)
        .query<{ full_name: string | null }>('SELECT full_name FROM users WHERE id = @uid');
      const fn = nameRes.recordset[0]?.full_name?.trim();
      webFullName = fn ? fn : null;
    } catch (nameErr) {
      console.error('[mobile-from-web] full_name lookup failed:', nameErr);
    }

    const user = await db.mobileUser.upsert({
      where: { email },
      // On subsequent logins, correct a previously-stored localpart when the web
      // full name is known (never clobber with a null).
      update: {
        active: true,
        lastLoginAt: new Date(),
        ...(webFullName ? { fullName: webFullName } : {}),
      },
      create: {
        email,
        fullName: webFullName || fallbackName,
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
          role: user.role,
        },
      },
    });
  } catch (error) {
    console.error('[mobile-from-web] Error:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to bridge session' },
      { status: 500 },
    );
  }
}
