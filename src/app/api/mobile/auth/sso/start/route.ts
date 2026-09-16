import { NextRequest, NextResponse } from 'next/server';
import { SignJWT } from 'jose';
import { resolveSsoStartRedirect } from '@/lib/sso-redirect';

/**
 * GET /api/mobile/auth/sso/start
 *
 * Kicks off the Microsoft OAuth2 authorization-code flow for the mobile-web
 * console. Mirrors the dashboard SSO initiation, but the callback mints a
 * mobile JWT (not a web cookie) and hands it back to the `/m` client.
 *
 * Azure app registration must whitelist both LAN and public reply URLs:
 *   {PUBLIC_APP_URL}/api/mobile/auth/sso/callback
 *   https://<public-host>/api/mobile/auth/sso/callback
 */

const TENANT_ID = process.env.AZURE_AD_TENANT_ID;
const CLIENT_ID = process.env.AZURE_AD_CLIENT_ID;

function getStateSecret(): Uint8Array {
  const raw = process.env.JWT_SECRET;
  if (!raw) throw new Error('JWT_SECRET environment variable is required');
  return new TextEncoder().encode(raw);
}

function sanitizeRedirect(url: string | null): string {
  if (!url) return '/m/assignments';
  if (url.startsWith('/') && !url.startsWith('//') && !/^[a-z][a-z\d+\-.]*:/i.test(url)) return url;
  return '/m/assignments';
}

async function signState(redirect: string, redirectUri: string): Promise<string> {
  return new SignJWT({ redirect, scope: 'mobile', redirectUri })
    .setProtectedHeader({ alg: 'HS256' })
    .setExpirationTime('10m')
    .sign(getStateSecret());
}

export async function GET(request: NextRequest) {
  if (!TENANT_ID || !CLIENT_ID) {
    return NextResponse.json(
      { success: false, error: 'SSO not configured: missing AZURE_AD_TENANT_ID or AZURE_AD_CLIENT_ID' },
      { status: 500 },
    );
  }

  const choice = resolveSsoStartRedirect(request, 'mobile');
  if (!choice) {
    console.error(
      '[mobile-sso/start] no redirect URI: set PUBLIC_APP_URL / AZURE_AD_MOBILE_REDIRECT_URI (LAN) or MOBILE_PUBLIC_HOSTS (public edge)',
    );
    return NextResponse.json(
      { success: false, error: 'SSO not configured: PUBLIC_APP_URL is required in production' },
      { status: 500 },
    );
  }

  const safeRedirect = sanitizeRedirect(request.nextUrl.searchParams.get('redirect'));

  const params = new URLSearchParams({
    client_id: CLIENT_ID,
    response_type: 'code',
    redirect_uri: choice.redirectUri,
    response_mode: 'query',
    scope: 'openid profile email User.Read',
    state: await signState(safeRedirect, choice.redirectUri),
    prompt: 'select_account',
  });

  return NextResponse.redirect(
    `https://login.microsoftonline.com/${TENANT_ID}/oauth2/v2.0/authorize?${params}`,
  );
}
