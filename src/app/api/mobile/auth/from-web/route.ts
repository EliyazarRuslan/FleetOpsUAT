import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/auth';
import { signMobileToken } from '@/lib/mobile-auth';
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

    const user = await db.mobileUser.upsert({
      where: { email },
      update: { active: true, lastLoginAt: new Date() },
      create: {
        email,
        fullName: fallbackName,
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
