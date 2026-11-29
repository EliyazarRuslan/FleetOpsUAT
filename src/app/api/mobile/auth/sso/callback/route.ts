import {
  canAccessMobileApp,
  currentMobileRole,
  getLinkedWebAccount,
} from '@/server/sessionAccount';
import { pickMobileFullName } from '@/server/mobileDisplayName';
import { NextRequest, NextResponse } from 'next/server';
import { jwtVerify } from 'jose';
import { db } from '@/server/db';
import { signMobileToken } from '@/lib/mobile-auth';
import { resolveSsoCallbackRedirect } from '@/lib/sso-redirect';
import { fetchWithTimeout } from '@/server/http/fetchWithTimeout';

/**
 * GET /api/mobile/auth/sso/callback
 *
 * Exchanges the Microsoft authorization code for tokens, resolves the user's
 * email, upserts a MobileUser (same rules as POST /api/mobile/auth/sso), mints
 * a 30-day mobile JWT, and hands it to the `/m` client via a URL fragment so
 * the token never lands in server logs on the final navigation.
 */

const TENANT_ID = process.env.AZURE_AD_TENANT_ID;
const CLIENT_ID = process.env.AZURE_AD_CLIENT_ID;
const CLIENT_SECRET = process.env.AZURE_AD_CLIENT_SECRET;
const DEFAULT_MOBILE_ROLE = 'FIELD_OFFICER';
const SSO_SENTINEL = 'sso:azure-ad';

function getStateSecret(): Uint8Array {
  const raw = process.env.JWT_SECRET;
  if (!raw) throw new Error('JWT_SECRET environment variable is required');
  return new TextEncoder().encode(raw);
}

async function verifyState(
  raw: string,
): Promise<{ redirect: string; redirectUri?: string } | null> {
  if (!raw) return null;
  try {
    const { payload } = await jwtVerify(raw, getStateSecret());
    const redirect =
      typeof payload.redirect === 'string' &&
      payload.redirect.startsWith('/') &&
      !payload.redirect.startsWith('//')
        ? payload.redirect
        : '/m/assignments';
    const redirectUri =
      typeof payload.redirectUri === 'string' ? payload.redirectUri : undefined;
    return { redirect, redirectUri };
  } catch {
    return null;
  }
}

interface GraphProfile {
  mail?: string;
  userPrincipalName?: string;
  displayName?: string;
}

interface TokenResponse {
  access_token?: string;
  id_token?: string;
}

function fail(base: string, reason: string): NextResponse {
  return NextResponse.redirect(`${base}/m/login?error=${encodeURIComponent(reason)}`);
}

// OAuth2 mandates a GET redirect URI; the one-time code is tied to redirect_uri
// and the signed `state` is verified before any side effect.
// react-doctor-disable-next-line react-doctor/nextjs-no-side-effect-in-get-handler
export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get('code');
  const rawState = request.nextUrl.searchParams.get('state') || '';
  const state = await verifyState(rawState);
  const oauthError = request.nextUrl.searchParams.get('error');

  const choice = resolveSsoCallbackRedirect(request, state?.redirectUri, 'mobile');
  if (!choice) {
    console.error('[mobile-sso/callback] no redirect URI configured');
    return NextResponse.json(
      { success: false, error: 'SSO not configured: PUBLIC_APP_URL is required in production' },
      { status: 500 },
    );
  }
  const { base, redirectUri } = choice;

  if (!state) {
    console.error('[mobile-sso/callback] invalid or missing state JWT');
    return fail(base, 'sso_invalid_state');
  }

  if (!TENANT_ID || !CLIENT_ID || !CLIENT_SECRET) {
    console.error('[mobile-sso/callback] missing Azure env');
    return fail(base, 'sso_not_configured');
  }

  if (oauthError || !code) {
    console.error('[mobile-sso/callback] oauth error:', oauthError);
    return fail(base, 'sso_denied');
  }

  try {
    const tokenRes = await fetchWithTimeout(
      `https://login.microsoftonline.com/${TENANT_ID}/oauth2/v2.0/token`,
      {
        timeoutMs: 10_000,
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          client_id: CLIENT_ID,
          client_secret: CLIENT_SECRET,
          code,
          redirect_uri: redirectUri,
          grant_type: 'authorization_code',
          scope: 'openid profile email User.Read',
        }),
        cache: 'no-store',
      },
    );

    if (!tokenRes.ok) {
      console.error('[mobile-sso/callback] token exchange failed:', tokenRes.status);
      return fail(base, 'sso_error');
    }

    const tokens: TokenResponse = await tokenRes.json();

    let email = '';
    let name = '';

    if (tokens.access_token) {
      try {
        const graphRes = await fetchWithTimeout('https://graph.microsoft.com/v1.0/me', {
          // Short: on timeout we fall back to the ID token below.
          timeoutMs: 5_000,
          headers: { Authorization: `Bearer ${tokens.access_token}` },
          cache: 'no-store',
        });
        if (graphRes.ok) {
          const profile: GraphProfile = await graphRes.json();
          email = (profile.mail || profile.userPrincipalName || '').toLowerCase().trim();
          name = profile.displayName || '';
        }
      } catch {
        // fall through to id_token
      }
    }

    if (!email && tokens.id_token) {
      try {
        const payload = JSON.parse(
          Buffer.from(tokens.id_token.split('.')[1], 'base64url').toString(),
        );
        email = (payload.email || payload.preferred_username || '').toLowerCase().trim();
        name = payload.name || '';
      } catch {
        // ignore
      }
    }

    if (!email || !email.includes('@')) {
      return fail(base, 'sso_no_email');
    }

    const linkedAccount = await getLinkedWebAccount(email);
    const existingMobile = await db.mobileUser.findUnique({ where: { email } });
    if (!linkedAccount || !canAccessMobileApp(linkedAccount)) {
      return fail(base, 'sso_mobile_access_denied');
    }
    if (existingMobile && !existingMobile.active) {
      return fail(base, 'sso_account_inactive');
    }

    // Web Users name wins; a shared account's Entra "CCR_1634" never clobbers it.
    const fullName = pickMobileFullName({
      email,
      webFullName: linkedAccount?.full_name,
      existing: existingMobile?.fullName,
      ssoName: name,
    });

    const user = await db.mobileUser.upsert({
      where: { email },
      update: { fullName, lastLoginAt: new Date() },
      create: {
        email,
        fullName,
        passwordHash: SSO_SENTINEL,
        role: DEFAULT_MOBILE_ROLE,
        active: true,
        lastLoginAt: new Date(),
      },
    });

    if (!user.active) return fail(base, 'sso_account_inactive');

    const token = await signMobileToken(user);
    const userPayload = Buffer.from(
      JSON.stringify({
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        role: currentMobileRole(linkedAccount, user.role),
      }),
    ).toString('base64url');

    // Hand token + user to the client via fragment (never sent to the server).
    const dest = state.redirect.startsWith('/m') ? state.redirect : '/m/assignments';
    return NextResponse.redirect(
      `${base}/m/sso/complete#token=${encodeURIComponent(token)}&u=${userPayload}&next=${encodeURIComponent(dest)}`,
    );
  } catch (err) {
    console.error('[mobile-sso/callback] error:', err);
    return fail(base, 'sso_error');
  }
}
